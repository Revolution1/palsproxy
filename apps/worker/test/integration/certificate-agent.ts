import {localCertificateIssuer,localIssuerSettings} from '../fixtures/local-certificate-issuer.ts';
import {CertificateWorkflowRunner} from '../../src/services/certificate-workflow-runner.ts';
import {CertificateTXTOperationsService} from '../../src/services/certificate-txt-operations.ts';
import {CertificateRenewalsService} from '../../src/services/certificate-renewals.ts';
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import {
  mkdtemp,
  mkdir,
  chmod,
  writeFile,
  readFile,
  rm,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { connect } from "node:tls";
import { createHash, X509Certificate } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { fixture } from "../fixtures/certificate-task.ts";
import { NodeConfigService } from "../../src/services/node-configs.ts";
import { certificateRenewalAt } from "../../src/domain/certificate-renewal.ts";

test(
  "one member Key consent renews only after real Agent loading and cleans stopped local certificate work",
  { timeout: 360000 },
  async (t) => {
    const { f, machine, node, p, input, token } = await fixture(t, true, {issuer:localIssuerSettings});
    const dir = await mkdtemp(join(tmpdir(), "palsproxy-certificate-agent-"));
    await chmod(dir, 0o700);
    for (const name of ["identity", "usage", "certs"])
      await mkdir(join(dir, name), { mode: 0o700 });
    let child: ReturnType<typeof spawn> | undefined;
    let exited: Promise<number | null> | undefined;
    t.after(async () => {
      if (child && child.exitCode === null && child.signalCode === null)
        child.kill("SIGKILL");
      if (exited) await exited;
      await rm(dir, { recursive: true, force: true });
      await assert.rejects(stat(dir), { code: "ENOENT" });
      t.diagnostic("The local Agent exited and its temporary certificate, identity and configuration directory was removed.");
    });
    const exec = promisify(execFile),
      binary = join(dir, "agent");
    await exec("go", ["build", "-o", binary, "./cmd/palsproxy-agent"], {
      cwd: fileURLToPath(new URL("../../../agent/", import.meta.url)),
      timeout: 60000,
    });
    await exec("openssl", [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=example.invalid",
      "-addext",
      "subjectAltName=DNS:example.invalid",
      "-addext",
      "basicConstraints=critical,CA:TRUE",
      "-addext",
      "keyUsage=critical,keyCertSign,digitalSignature",
      "-keyout",
      join(dir, "certs/key.pem"),
      "-out",
      join(dir, "certs/cert.pem"),
    ]);
    await chmod(join(dir, "certs/key.pem"), 0o600);
    const ca = await readFile(join(dir, "certs/cert.pem"));
    const reservation = createServer();
    await new Promise<void>((resolve) =>
      reservation.listen(0, "127.0.0.1", resolve),
    );
    const port = (reservation.address() as { port: number }).port;
    await new Promise<void>((resolve) => reservation.close(() => resolve()));
    const configs = new NodeConfigService(f.env, p),
      current = await configs.get(machine, node.node_id);
    await configs.update(machine, node.node_id, current.machine_revision, {
      name: node.name,
      settings: {
        ...node.settings,
        port,
        server: "127.0.0.1",
        server_port: port,
      },
      member_ids: node.member_ids,
      node_revision: node.revision,
    });
    // Reconcile the already-shared source before pinning the certificate request.
    assert.equal(
      (
        await f.request("/agent/configuration", "", "GET", undefined, {
          Authorization: "Bearer " + token,
        })
      ).status,
      200,
    );
    const configured = await configs.get(machine, node.node_id);
    const path = `/machines/${machine}/nodes/${node.node_id}/certificate-tasks`;
    const memberKey = await f.createKey("alice");
    const renewalPath=`/machines/${machine}/nodes/${node.node_id}/certificate-renewal`;
    const readPolicy = async () => {
      const response = await f.request(renewalPath, memberKey.token);
      assert.equal(response.status, 200);
      return (await response.json()).policy;
    };
    const requested = await f.request(path+"/automatic", memberKey.token, "POST", {
      ...input,
      deploy:true,
      renew_after_install:true,
      node_revision: configured.node.revision,
    });
    assert.equal(requested.status, 201, await requested.clone().text());
    assert.equal(await readPolicy(), null, "consent alone must not create a renewal policy");
    await writeFile(
      join(dir, "identity/identity.json"),
      JSON.stringify({ panel_origin: f.runtimeURL, machine_token: token }),
      { mode: 0o600 },
    );
    const config = join(dir, "managed.json");
    await writeFile(
      config,
      JSON.stringify({
        reporting: { sync_seconds: 30, certificate_poll_seconds: 30, usage_flush_seconds: 30 },
        machine_id: machine,
        identity_dir: join(dir, "identity"),
        usage_dir: join(dir, "usage"),
        certificate_dir: join(dir, "certs"),
        issued_certificate_ca:join(dir,"certs/cert.pem"),
        certificates: {
          main: {
            certificate: "cert.pem",
            private_key: "key.pem",
            ca: "cert.pem",
          },
        },
      }),
      { mode: 0o600 },
    );
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PALSPROXY_PANEL_ORIGIN: f.runtimeURL!,
    };
    delete env.PALSPROXY_MACHINE_TOKEN;
    child = spawn(
      binary,
      ["managed", "--config", config, "--allow-local-http"],
      { env, stdio: ["ignore", "pipe", "pipe"] },
    );
    exited = new Promise((resolve, reject) => {
      child!.once("error", reject);
      child!.once("exit", resolve);
    });
    let output = "";
    for (const stream of [child.stdout, child.stderr])
      stream!.on("data", (data) => {
        output = (output + String(data)).slice(-65536);
      });
    let ready: any;
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      assert.equal(child.exitCode, null, "managed exited during preparation");
      const latest = await (await f.request(path, "alice")).json();
      if (latest.task?.state === "csr_ready") {
        ready = latest.task;
        break;
      }
      await pause(100);
    }
    assert(ready, "Agent did not submit CSR");
    assert.equal(ready.revision, 2);
    assert.match(ready.csr_sha256, /^[a-f0-9]{64}$/);
    const peerFingerprint = () => new Promise<string>((resolve, reject) => {
      const socket = connect({
        host: "127.0.0.1",
        port,
        servername: "example.invalid",
        ca,
      });
      socket.setTimeout(3000, () =>
        socket.destroy(new Error("TLS observation timeout")),
      );
      socket.once("error", reject);
      socket.once("secureConnect", () => {
        resolve(
          createHash("sha256")
            .update(socket.getPeerCertificate().raw)
            .digest("hex"),
        );
        socket.destroy();
      });
    });
    assert.equal(
      await peerFingerprint(),
      createHash("sha256").update(new X509Certificate(ca).raw).digest("hex"),
    );
    // The test-only issuer signs actual Agent CSRs locally; no external CA or DNS is contacted.
    const local=localCertificateIssuer(f.env,dir);
    const runner=new CertificateWorkflowRunner(f.env,local.issuer,new CertificateTXTOperationsService(f.env,local.issuer,()=>local.provider));
    async function finish(id:string,previous:string){
      const until=Date.now()+140000;let last='';
      while(Date.now()<until){
        assert.equal(child!.exitCode,null,'managed exited during certificate workflow');
        const before=await f.request(path+'/'+id+'/workflow',memberKey.token);
        assert.equal(before.status,200);
        const waiting=(await before.json()).workflow;
        let waitingForAgent=false;
        if(waiting.state==='active' && waiting.stage==='preparing'){
          const task=await f.request(path+'/'+id,memberKey.token);
          assert.equal(task.status,200);
          waitingForAgent=(await task.json()).state!=='csr_ready';
        }
        if(waiting.state==='active' && ['delivery','loading'].includes(waiting.stage)){
          const observation=await f.request(path+'/'+id+'/deployment',memberKey.token);
          assert.equal(observation.status,200);
          const evidence=await observation.json();
          waitingForAgent=waiting.stage==='delivery'?evidence.received_at===null:evidence.loading.state!=='loaded';
        }
        if(waitingForAgent){
          if(id===input.request_id)assert.equal(await readPolicy(),null);
          // Wait for the real Agent's normal reporting cadence without consuming retry attempts.
          await pause(4000);
          continue;
        }
        // Accelerate only scheduler eligibility, preserving all leases, deadlines and retry budgets.
        await f.db.prepare("UPDATE certificate_workflows SET next_run_at=0 WHERE request_id=? AND state='active'").bind(id).run();
        await runner.runPending();
        const response=await f.request(path+'/'+id+'/workflow',memberKey.token);assert.equal(response.status,200);
        const w=(await response.json()).workflow;
        if(w.stage!==last){last=w.stage;t.diagnostic('certificate stage: '+last);}
        assert.equal(w.last_error,null,'workflow stopped: '+w.last_error);
        if(w.state==='completed'){
          const loaded=await f.request(path+'/'+id+'/deployment',memberKey.token);
          assert.equal(loaded.status,200);
          assert.equal((await loaded.json()).loading.state,'loaded','completion requires actual Agent loading');
          return;
        }
        if(id===input.request_id)
          assert.equal(await readPolicy(),null,'renewal policy must wait for confirmed Agent loading');
        if(!['loading'].includes(w.stage))assert.equal(await peerFingerprint(),previous,'old listener certificate changed before deployment');
        await pause(4000);
      }
      assert.fail('certificate workflow did not complete');
    }
    const original=createHash('sha256').update(new X509Certificate(ca).raw).digest('hex');
    await finish(input.request_id,original);
    const first=local.certificate(input.request_id)!.fingerprint_sha256;
    assert.notEqual(first,original);assert.equal(await peerFingerprint(),first);
    const automatic=await readPolicy();
    assert.equal(automatic.state,'active');
    assert.equal(automatic.base_request_id,input.request_id);
    assert.equal(automatic.revision,1);
    assert.equal(automatic.active_request_id,null);
    const validity=await f.db.prepare("SELECT json_extract(receipt_json,'$.certificate.not_before') AS start,json_extract(receipt_json,'$.certificate.not_after') AS end FROM certificate_issuance_operations WHERE request_id=?").bind(input.request_id).first<{start:string;end:string}>();
    assert(validity);
    assert.equal(automatic.next_run_at,certificateRenewalAt(validity.start,validity.end));
    t.diagnostic('The initial confirmed loading created the renewal policy without a separate enable request.');
    await f.db.prepare('UPDATE certificate_renewal_policies SET next_run_at=0 WHERE node_id=?').bind(node.node_id).run();
    await new CertificateRenewalsService(f.env).runPending();
    const policy=await readPolicy();
    assert(policy.active_request_id);
    await finish(policy.active_request_id,first);
    const renewed=local.certificate(policy.active_request_id)!.fingerprint_sha256;
    assert.notEqual(renewed,first);assert.equal(await peerFingerprint(),renewed);
    assert.deepEqual(local.counts(),{creates:2,deletes:2,signatures:2,recoveries:2});
    await f.db.prepare('UPDATE certificate_renewal_policies SET next_run_at=0 WHERE node_id=?').bind(node.node_id).run();
    await new CertificateRenewalsService(f.env).runPending();
    const next=await readPolicy();
    assert.equal(next.base_request_id,policy.active_request_id);assert.equal(next.active_request_id,null);
    // Stop a subsequent child after its exact TXT exists, keeping the selected certificate in service.
    await f.db.prepare('UPDATE certificate_renewal_policies SET next_run_at=0 WHERE node_id=?').bind(node.node_id).run();
    await new CertificateRenewalsService(f.env).runPending();
    const stopping=await readPolicy();
    assert(stopping.active_request_id);
    const stopDeadline=Date.now()+60000;
    let pending;
    while(Date.now()<stopDeadline){
      const task=await f.request(path+'/'+stopping.active_request_id,memberKey.token);
      assert.equal(task.status,200);
      if((await task.json()).state!=='csr_ready'){
        await pause(1000);
        continue;
      }
      await f.db.prepare("UPDATE certificate_workflows SET next_run_at=0 WHERE request_id=? AND state='active'").bind(stopping.active_request_id).run();
      await runner.runPending();
      const response=await f.request(path+'/'+stopping.active_request_id+'/workflow',memberKey.token);
      assert.equal(response.status,200);
      pending=(await response.json()).workflow;
      assert.equal(pending.last_error,null);
      if(pending.stage==='challenge')break;
      await pause(1000);
    }
    assert.equal(pending?.stage,'challenge','the cleanup branch needs an existing local TXT');
    assert.equal(await f.db.prepare('SELECT state FROM certificate_txt_operations WHERE request_id=?').bind(stopping.active_request_id).first('state'),'present');
    const disabled=await f.request(renewalPath,memberKey.token,'PUT',{enabled:false,request_id:next.base_request_id,revision:stopping.revision});
    assert.equal(disabled.status,200);
    assert.equal((await disabled.json()).policy.state,'disabled');
    const cancelled=await f.request(path+'/'+stopping.active_request_id+'/workflow/cancel',memberKey.token,'POST',{}, {'If-Match':'"'+pending.revision+'"'});
    assert.equal(cancelled.status,200);
    assert.equal((await cancelled.json()).workflow.state,'cancel_requested');
    await runner.runPending();
    const cleaned=await f.request(path+'/'+stopping.active_request_id+'/workflow',memberKey.token);
    assert.equal(cleaned.status,200);
    assert.equal((await cleaned.json()).workflow.state,'cancelled');
    assert.equal(await f.db.prepare('SELECT state FROM certificate_txt_operations WHERE request_id=?').bind(stopping.active_request_id).first('state'),'cleaned');
    const stoppedTaskCount=await f.db.prepare('SELECT count(*) AS n FROM certificate_tasks').first('n');
    await new CertificateRenewalsService(f.env).runPending();
    assert.equal(await f.db.prepare('SELECT count(*) AS n FROM certificate_tasks').first('n'),stoppedTaskCount);
    assert.equal((await readPolicy()).state,'disabled');
    assert.equal(await f.db.prepare('SELECT request_id FROM node_certificate_selections WHERE node_id=?').bind(node.node_id).first('request_id'),policy.active_request_id);
    assert.equal(await peerFingerprint(),renewed,'disabling and cleanup preserve the loaded certificate');
    assert.deepEqual(local.counts(),{creates:3,deletes:3,signatures:2,recoveries:2});
    t.diagnostic('Stopping removed only the pending local TXT; the renewed listener certificate stayed loaded and no new child was dispatched.');
    child.kill("SIGTERM");
    assert.equal(
      await Promise.race([
        exited,
        pause(5000).then(() => {
          throw new Error("Agent shutdown timed out");
        }),
      ]),
      0,
    );
    assert(
      !output.includes(token) &&
        !output.includes(memberKey.token) &&
        !output.includes("PRIVATE KEY") &&
        !output.includes("CERTIFICATE REQUEST"),
    );
    const state = join(dir, "certs/requests");
    assert.equal(
      (await stat(join(state, "certificate-requests.db"))).mode & 0o777,
      0o600,
    );
    const repeated = await exec(binary, [
      "prepare-certificate-request",
      "--allow-local-http",
      "--state-dir",
      state,
      "--panel-origin",
      f.runtimeURL!,
      "--machine-id",
      machine,
      "--node-id",
      node.node_id,
      "--node-revision",
      String(configured.node.revision),
      "--request-id",
      input.request_id,
      "--server-name",
      "example.invalid",
    ]);
    assert.equal(JSON.parse(repeated.stdout).csr_sha256, ready.csr_sha256);
  },
);

import { isIPv4 } from "node:net";
import { startSingBox } from "./mihomo-client.ts";
import { executeSiteDNSCleanup } from "../../src/services/site-dns-cleanup.ts";
import { CertificateWorkflowRunner } from "../../src/services/certificate-workflow-runner.ts";
import { CertificateTXTOperationsService } from "../../src/services/certificate-txt-operations.ts";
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
import { circleFixture } from "../fixtures/circle.ts";
import { MachineRepository } from "../../src/repositories/machines.ts";
import { digest } from "../../src/services/setup.ts";
import { SiteDNSRunner } from "../../src/services/site-dns-runner.ts";
import { SiteCertificateDispatchRepository } from "../../src/repositories/site-certificate-dispatch.ts";
import { siteDNSConfig } from "../../src/domain/site-dns.ts";
import { CertificateIssuer } from "../fixtures/external-issuer.ts";
import { CloudflareDNS } from "../../src/adapters/cloudflare-dns.ts";
import type { Principal } from "../../src/services/principal.ts";
import { NodeConfigService } from "../../src/services/node-configs.ts";

test(
  "live site DNS and staging CA deliver a matching certificate to a real Trojan Agent",
  { timeout: 600000, skip: !process.env.PALSPROXY_SITE_DNS_LIVE },
  async (t) => {
    const root = process.env.PALSPROXY_SITE_DNS_LIVE!;
    const values = Object.fromEntries(
      (await readFile(join(root, "acceptance.env"), "utf8"))
        .split("\n")
        .filter((line) => line.includes("="))
        .map((line) => {
          const i = line.indexOf("=");
          return [
            line.slice(0, i).trim(),
            line
              .slice(i + 1)
              .trim()
              .replace(/^["']|["']$/g, ""),
          ];
        }),
    );
    const serverIPv4 = values.TEST_SERVER_IPV4;
    assert.ok(isIPv4(serverIPv4), "Set TEST_SERVER_IPV4 in acceptance.env");
    const runtime = JSON.parse(
      await readFile(join(root, "issuer-runtime.json"), "utf8"),
    );
    const instance = crypto.randomUUID();
    const issuerSettings = {
      CERTIFICATE_ISSUER_ORIGIN: "https://issuer.example.invalid",
      CERTIFICATE_ISSUER_ID: runtime.issuer_id,
      CERTIFICATE_ISSUER_MODE: "external-test", CERTIFICATE_ISSUER_TOKEN: runtime.token,
      CERTIFICATE_ISSUER_ACCOUNT_URL: runtime.account_url,
      CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256: runtime.account_key_sha256,
    };
    let provider: CloudflareDNS | undefined,
      cleanupName = "",
      cleanupId = "",
      expected: any[] = [];
    t.after(async () => {
      if (!provider) return;
      const snapshot = await provider.certificateTXTSnapshot(
        cleanupName,
        cleanupId,
      );
      for (const record of snapshot.records)
        if (snapshot.marked.has(record.id))
          await provider.deleteCertificateTXT(
            cleanupName,
            record.content,
            cleanupId,
            record,
          );
      if (!expected.length) {
        const recovered = await provider.recoverCreation(
          cleanupName,
          cleanupId,
          [
            {
              name: cleanupName,
              type: "A",
              content: serverIPv4,
              ttl: 300,
              proxied: false,
            },
          ],
        );
        if (recovered.state === "confirmed") expected = recovered.records;
      }
      if (expected.length) {
        const result = await executeSiteDNSCleanup(
          {
            name: cleanupName,
            creationId: cleanupId,
            cleanupId: crypto.randomUUID(),
            records: expected,
            submitted: false,
          },
          provider,
          async () => true,
        );
        assert.equal(
          result.state,
          "confirmed",
          "DNS cleanup requires read-only recovery",
        );
      }
      assert.equal((await provider.records(cleanupName)).length, 0);
      t.diagnostic("Exact A/TXT cleanup verified");
    });
    const f = await circleFixture(t, {
      runtime: true,
      issuer: issuerSettings,
      siteDNS: {
        SITE_DNS_ENABLED: "true",
        SITE_DNS_INSTANCE_ID: instance,
        SITE_DNS_ZONE_ID: values.SITE_DNS_ZONE_ID,
        SITE_DNS_ZONE_NAME: values.SITE_DNS_ZONE_NAME,
        SITE_DNS_TEMPLATE: values.SITE_DNS_TEMPLATE,
        SITE_DNS_TOKEN: values.SITE_DNS_TOKEN,
      },
    });
    const p: Principal = {
      id: f.ids.alice,
      kind: "session",
      role: "member",
      hash: await digest(f.cookies.alice.split("=")[1]),
      created_at: 100,
    };
    const machine = crypto.randomUUID(),
      token = "pm_" + "f".repeat(64);
    await new MachineRepository(f.db).create(p, machine, {
      name: "Live site DNS Trojan",
    });
    await f.db
      .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
      .bind(machine)
      .run();
    const created = await f.request(
      `/machines/${machine}/nodes`,
      "alice",
      "POST",
      {
        name: "Live site DNS Trojan",
        settings: {
          protocol: "trojan",
          listen: "127.0.0.1",
          port: 443,
          server: serverIPv4,
          server_port: 443,
          server_name: "placeholder.invalid",
          certificate_ref: "main",
        },
      },
      { "If-Match": '"1"' },
    );
    assert.equal(created.status, 201);
    const node = (await created.json()) as any;
    const binding = await f.db
      .prepare("SELECT * FROM site_node_dns WHERE node_id=?")
      .bind(node.node_id)
      .first<any>();
    cleanupName = binding.name;
    cleanupId = binding.binding_id;
    provider = new CloudflareDNS({
      token: values.SITE_DNS_TOKEN,
      zone_id: values.SITE_DNS_ZONE_ID,
      zone_name: values.SITE_DNS_ZONE_NAME,
      names: [cleanupName],
      ownership: { instance, node: node.node_id, binding: cleanupId },
    });
    await writeFile(
      join(root, "live-node.json"),
      JSON.stringify({
        name: cleanupName,
        node_id: node.node_id,
        binding_id: cleanupId,
        instance,
        records: [],
      }),
      { mode: 0o600 },
    );
    for (let i = 0; i < 6; i++) {
      await new SiteDNSRunner(f.env).runPending();
      if (
        (await f.db
          .prepare("SELECT state FROM site_node_dns WHERE node_id=?")
          .bind(node.node_id)
          .first("state")) === "configured"
      )
        break;
      await pause(1000);
    }
    assert.equal(
      await f.db
        .prepare("SELECT state FROM site_node_dns WHERE node_id=?")
        .bind(node.node_id)
        .first("state"),
      "configured",
    );
    expected = JSON.parse(
      (await f.db
        .prepare("SELECT records FROM site_node_dns WHERE node_id=?")
        .bind(node.node_id)
        .first("records")) as string,
    );
    await writeFile(
      join(root, "live-node.json"),
      JSON.stringify({
        name: cleanupName,
        node_id: node.node_id,
        binding_id: cleanupId,
        instance,
        records: expected,
      }),
      { mode: 0o600 },
    );
    await f.db
      .prepare(
        "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,unixepoch())",
      )
      .bind(crypto.randomUUID(), machine, await digest(token))
      .run();
    const input = { request_id: cleanupId };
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
      "/CN=" + node.settings.server_name,
      "-addext",
      "subjectAltName=DNS:" + node.settings.server_name,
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
    const ca = Buffer.concat([
      await readFile(join(dir, "certs/cert.pem")),
      await readFile(join(root, "staging-roots.pem")),
    ]);
    await writeFile(join(dir, "certs/trust.pem"), ca, { mode: 0o600 });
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
        server: node.settings.server,
        server_port: port,
      },
      member_ids: [p.id],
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
    const issuer = new CertificateIssuer(f.env, ((url: any, init: any) =>
      fetch(
        String(url).replace(
          "https://issuer.example.invalid",
          "http://127.0.0.1:9791",
        ),
        init,
      )) as typeof fetch);
    await new SiteCertificateDispatchRepository(f.db).dispatch(
      siteDNSConfig(f.env)!,
      issuer.binding(),
    );
    await writeFile(
      join(dir, "identity/identity.json"),
      JSON.stringify({ panel_origin: f.runtimeURL, machine_token: token }),
      { mode: 0o600 },
    );
    const config = join(dir, "managed.json");
    await writeFile(
      config,
      JSON.stringify({
        machine_id: machine,
        identity_dir: join(dir, "identity"),
        usage_dir: join(dir, "usage"),
        certificate_dir: join(dir, "certs"),
        issued_certificate_ca: join(dir, "certs/trust.pem"),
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
    const peerFingerprint = () =>
      new Promise<string>((resolve, reject) => {
        const socket = connect({
          host: "127.0.0.1",
          port,
          servername: node.settings.server_name,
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
    const runner = new CertificateWorkflowRunner(
      f.env,
      issuer,
      new CertificateTXTOperationsService(f.env, issuer),
    );
    async function finish(id: string, previous: string) {
      const until = Date.now() + 360000;
      let last = "";
      while (Date.now() < until) {
        assert.equal(
          child!.exitCode,
          null,
          "managed exited during certificate workflow",
        );

        await runner.runPending();
        const response = await f.request(
          path + "/" + id + "/workflow",
          "alice",
        );
        assert.equal(response.status, 200);
        const w = (await response.json()).workflow;
        if (w.stage !== last) {
          last = w.stage;
          t.diagnostic("certificate stage: " + last);
        }
        assert.equal(w.last_error, null, "workflow stopped: " + w.last_error);
        if (w.state === "completed") return;
        if (!["loading"].includes(w.stage))
          assert.equal(
            await peerFingerprint(),
            previous,
            "old listener certificate changed before deployment",
          );
        await pause(4000);
      }
      assert.fail("certificate workflow did not complete");
    }
    const original = createHash("sha256")
      .update(new X509Certificate(ca).raw)
      .digest("hex");
    await finish(input.request_id, original);
    const first = await peerFingerprint();
    assert.notEqual(first, original);
    t.diagnostic(
      "Staging certificate loaded with hostname and trust verification",
    );
    const clientBinary = process.env.PALSPROXY_SING_BOX_BIN;
    assert(
      clientBinary,
      "Provide a verified sing-box binary for live Trojan acceptance",
    );
    const createdSubscription = await f.request(
      "/subscriptions",
      "alice",
      "POST",
      {
        name: "Staging Trojan acceptance",
        target: "sing-box",
        inputs: [
          { source_id: machine, required: true, selector: { mode: "all" } },
        ],
      },
    );
    assert.equal(createdSubscription.status, 201);
    const subscription = (await createdSubscription.json()) as { id: string };
    const link = (await (
      await f.request("/subscriptions/" + subscription.id + "/link", "alice")
    ).json()) as { url: string };
    const downloaded = await f.request(
      new URL(link.url).pathname.replace("/api/v1", ""),
      "",
    );
    assert.equal(downloaded.status, 200);
    const clientConfig = JSON.parse(await downloaded.text());
    const outbound = clientConfig.outbounds.find(
      (o: any) => o.type === "trojan",
    );
    assert.equal(outbound.server, cleanupName);
    assert.equal(outbound.tls.server_name, cleanupName);
    // Only the isolated local transport destination changes; SNI and certificate verification remain intact.
    outbound.server = "127.0.0.1";
    const echo = createServer((socket) => socket.pipe(socket));
    await new Promise<void>((resolve) => echo.listen(0, "127.0.0.1", resolve));
    const client = await startSingBox(
      clientBinary,
      join(dir, "sing-box"),
      JSON.stringify(clientConfig),
      await readFile(join(root, "staging-roots.pem")),
    );
    try {
      const payload = Buffer.alloc(16384, 69);
      assert.deepEqual(
        await client.transfer(
          (echo.address() as { port: number }).port,
          payload,
        ),
        payload,
      );
    } finally {
      await client.close();
      await new Promise<void>((resolve) => echo.close(() => resolve()));
    }
    t.diagnostic(
      "Native sing-box forwarded 16384 bytes through Trojan with staging trust and hostname verification",
    );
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
      node.settings.server_name,
    ]);
    assert.equal(JSON.parse(repeated.stdout).csr_sha256, ready.csr_sha256);
  },
);

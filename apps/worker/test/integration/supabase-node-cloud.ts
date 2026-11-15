import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { parseEnv, promisify } from "node:util";
import { execFile } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID, createHash } from "node:crypto";
import { identityDatabase } from "../fixtures/identity-database.ts";
import { rpcWorker } from "../fixtures/supabase-rpc-worker.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore, authStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { startSingBox } from "./mihomo-client.ts";
const run = promisify(execFile);
// Explicit opt-in: real Cloudflare DNS/ACME and the authorized sub2api test host.
test(
  "Cloudflare RPC Trojan DNS/TLS and sharing lifecycle",
  { skip: process.env.PALSPROXY_TEST_NODE_CLOUD !== "1", timeout: 3600000 },
  async (t) => {
    let preserve = false;
    const f = await identityDatabase(t, "supabase_rpc", {
        preserve: () => preserve,
      }),
      { env } = f;
    const folder = resolve("work/identity-rpc-test", env.PG!.options.schema);
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const root = resolve("work/node-release-acceptance"),
      account = JSON.parse(
        await readFile(resolve(root, "account.json"), "utf8"),
      ),
      dns = parseEnv(await readFile("work/site-dns/acceptance.env", "utf8"));
    assert.equal(dns.SITE_DNS_TEMPLATE, "*.n.palsproxy.revol.one");
    assert.equal(dns.SITE_DNS_ZONE_NAME, "revol.one");
    env.DATA_ENCRYPTION_KEY = await digest(randomUUID());
    await initialize(
      instanceStore(env),
      {
        siteName: "Node acceptance",
        ownerName: "Owner",
        ownerEmail: "node-cloud@example.invalid",
      },
      "node-cloud-setup",
    );
    const auth = await AuthService.create(env),
      token = await auth.bootstrap(
        "node-cloud@example.invalid",
        "node-cloud-password-" + randomUUID(),
        env.SETUP_SECRET!,
      ),
      owner = (await auth.session(token))!;
    const now = Math.floor(Date.now() / 1000),
      invitation = randomUUID(),
      invitationHash = await digest(invitation);
    await f.invite(invitation, invitationHash, owner.id, now);
    const alice = await authStore(env).bindGithub(
        {
          state_hash: "state",
          verifier_hash: "verifier",
          invitation_hash: invitationHash,
          bootstrap_member_id: null,
          policy_epoch: auth.policy.github_epoch,
          expires_at: now + 60,
        },
        "node-cloud-alice",
        "alice-node@example.invalid",
        "Alice",
        now,
      ),
      aliceToken = await digest(randomUUID());
    await authStore(env).issue(
      await digest(aliceToken),
      alice,
      "github",
      auth.policy.github_epoch,
      0,
      now,
    );
    const id = randomUUID().slice(0, 8),
      container = "palsproxy-test-rpc-" + id,
      remote = "/root/palsproxy-test/" + container,
      sshConfig = resolve("work/ssh/config");
    const ssh = async (command: string) =>
      (
        await run(
          "ssh",
          [
            "-F",
            sshConfig,
            "-o",
            "BatchMode=yes",
            "-o",
            "ConnectTimeout=10",
            "sub2api-palsproxy",
            command,
          ],
          { timeout: 90000, maxBuffer: 65536 },
        )
      ).stdout.trim();
    const copy = async (file: string, name: string) =>
      run(
        "scp",
        [
          "-F",
          sshConfig,
          "-p",
          file,
          "sub2api-palsproxy:" + remote + "/" + name,
        ],
        { timeout: 120000, maxBuffer: 65536 },
      );
    let cloud: Awaited<ReturnType<typeof rpcWorker>> | undefined,
      client: Awaited<ReturnType<typeof startSingBox>> | undefined,
      machine: any,
      node: any,
      host: string | undefined,
      sequence = 0,
      remoteCreated = false,
      borrowedPublicPort = false;
    const evidence: Record<string, unknown> = {
      at: new Date().toISOString(),
      runtime: "Cloudflare Worker and Supabase HTTPS RPC",
      ca: "production",
      agent_host: "sub2api",
      port: 443,
      free_plan_verified: false,
    };
    const save = () =>
      writeFile(
        resolve(folder, "node-result.json"),
        JSON.stringify(evidence, null, 2) + "\n",
        { mode: 0o600 },
      );
    const phase = (message: string) => {
      evidence.phase = message;
      t.diagnostic(message);
      return save();
    };
    async function api(
      path: string,
      method = "GET",
      body?: unknown,
      revision?: number,
      session = token,
    ) {
      const response = await cloud!.api("/api/v1" + path, method, body, {
        Cookie: "__Host-palsproxy_session=" + session,
        "Idempotency-Key": "node-cloud-" + String(++sequence).padStart(10, "0"),
        ...(revision ? { "If-Match": `"${revision}"` } : {}),
      });
      const value = (await response.json()) as any;
      if (!response.ok)
        throw Error(
          `${method} ${path.replace(/[a-f0-9-]{36}/g, "[id]")}: ${response.status} ${value.error?.code ?? "unknown"}`,
        );
      return value;
    }
    async function wait(
      label: string,
      check: () => Promise<boolean>,
      timeout = 2700000,
    ) {
      const end = Date.now() + timeout;
      let n = 0;
      while (Date.now() < end) {
        if (await check()) {
          await phase(label + " verified");
          return;
        }
        if (n++ % 3 === 0) t.diagnostic("waiting: " + label);
        await delay(10000);
      }
      throw Error("Timed out: " + label);
    }
    async function share(visibility: "private" | "circle") {
      const proposal = await api(
        "/sources/" + machine.id + "/sharing/preview",
        "POST",
        {
          sharing: { visibility, groups: [], excluded_member_ids: [] },
          distribution: null,
        },
      );
      await api(
        "/sources/" + machine.id + "/sharing",
        "PUT",
        { ...proposal.proposal, preview_token: proposal.preview_token },
        proposal.revision,
      );
    }
    try {
      const preloadedAgent=process.env.PALSPROXY_TEST_REMOTE_AGENT;
      if(preloadedAgent){
        assert.match(preloadedAgent,/^\/root\/palsproxy-test\/palsproxy-test-[a-z0-9-]+\/agent$/);
        const expected=createHash("sha256").update(await readFile(resolve(root,"agent-linux"))).digest("hex");
        assert.equal((await ssh("sha256sum "+preloadedAgent)).split(/\s+/)[0],expected);
      }
      await phase("deploying isolated Worker");
      cloud = await rpcWorker({
        origin: env.SUPABASE_URL!,
        rpc: env.SUPABASE_IDENTITY_FUNCTION!,
        apiKey: env.SUPABASE_SECRET_KEY!,
        folder,
        application: {
          entry: resolve("apps/worker/src/entry-supabase.ts"),
          setupSecret: env.SETUP_SECRET!,
          dataEncryptionKey: env.DATA_ENCRYPTION_KEY,
          nodeSecrets: {
            dnsToken: dns.SITE_DNS_TOKEN!,
            accountJWK: JSON.stringify(account.account_jwk),
          },
          backgroundCrons: ["*/2 * * * *", "1-59/2 * * * *"],
          vars: {
            DATABASE_PROVIDER: "postgres",
            DATABASE_WRITE_BUDGET_MODE: "off",
            POSTGRES_FEATURE_SET: "identity-preview",
            POSTGRES_OPTIONS_JSON: '{"transport":"supabase_rpc"}',
            AUTH_EMAIL_PASSWORD_ENABLED: "true",
            AUTH_GITHUB_ENABLED: "true",
            AUTH_CONFIG_REVISION: "1",
            DISTRIBUTION_IP_MODE: "cloudflare",
            SCRIPT_EXECUTION_ENABLED: "false",
            BACKGROUND_EXECUTION_MODE: "durable",
            SITE_DNS_ENABLED: "true",
            SITE_DNS_CERTIFICATES_ENABLED: "true",
            SITE_DNS_INSTANCE_ID: randomUUID(),
            SITE_DNS_ZONE_ID: dns.SITE_DNS_ZONE_ID!,
            SITE_DNS_ZONE_NAME: dns.SITE_DNS_ZONE_NAME!,
            SITE_DNS_TEMPLATE: dns.SITE_DNS_TEMPLATE!,
            CERTIFICATE_ISSUER_ENVIRONMENT: "production",
            CERTIFICATE_ISSUER_ID: randomUUID(),
            CERTIFICATE_ISSUER_ACCOUNT_URL: account.account.account_url,
            CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256:
              account.account.account_key_sha256,
          },
        },
      });
      const origin = new URL((await cloud.api("/api/v1/system/status")).url)
        .origin;
      machine = await api("/machines", "POST", { name: "Isolated RPC Trojan" });
      const enrollment = await api(
        "/machines/" + machine.id + "/enrollment",
        "POST",
        {},
        machine.revision,
      );
      const image = await ssh(
        "docker inspect --format '{{.Image}}' palsproxy-test-managed",
      );
      assert.match(image, /^sha256:[a-f0-9]{64}$/);
      assert.equal(await ssh("ss -ltnH 'sport = :53383'"), "");
      await ssh("mkdir -m 700 " + remote);
      remoteCreated = true;
      if(preloadedAgent)await ssh(`cp ${preloadedAgent} ${remote}/agent`);
      else await copy(resolve(root, "agent-linux"), "agent");
      await writeFile(
        resolve(folder, "enroll.env"),
        "PALSPROXY_PANEL_ORIGIN=" +
          origin +
          "\nPALSPROXY_ENROLLMENT_TOKEN=" +
          enrollment.token +
          "\n",
        { mode: 0o600 },
      );
      await copy(resolve(folder, "enroll.env"), "enroll.env");
      await ssh(
        `chmod 700 ${remote}/agent; docker run --rm --pull=never --name ${container}-enroll --network host --env-file ${remote}/enroll.env --mount type=bind,src=${remote},dst=/state --entrypoint /state/agent ${image} enroll --identity-dir /state/identity >/dev/null; rm ${remote}/enroll.env`,
      );
      await rm(resolve(folder, "enroll.env"));
      await ssh(`mkdir -m 700 ${remote}/usage ${remote}/certificates`);
      await writeFile(
        resolve(folder, "managed.json"),
        JSON.stringify({
          machine_id: machine.id,
          identity_dir: "/state/identity",
          usage_dir: "/state/usage",
          certificate_dir: "/state/certificates",
          certificates: {},
          issued_certificate_ca: "system",
          reporting: {
            sync_seconds: 60,
            certificate_poll_seconds: 60,
            usage_flush_seconds: 60,
          },
        }),
        { mode: 0o600 },
      );
      await copy(resolve(folder, "managed.json"), "managed.json");
      await ssh(
        `docker run -d --pull=never --name ${container} --network host --read-only --cap-drop ALL --security-opt no-new-privileges --memory 384m --cpus 0.5 --env PALSPROXY_PANEL_ORIGIN=${origin} --mount type=bind,src=${remote},dst=/state --entrypoint /state/agent ${image} managed --config /state/managed.json >/dev/null`,
      );
      machine = await api("/machines/" + machine.id);
      node = await api(
        "/machines/" + machine.id + "/nodes",
        "POST",
        {
          name: "Public RPC Trojan",
          settings: {
            protocol: "trojan",
            listen: "0.0.0.0",
            port: 53383,
            server: "5.223.87.185",
            server_port: 443,
            server_name: "pending.invalid",
            certificate_ref: "main",
          },
        },
        machine.revision,
      );
      await writeFile(
        resolve(folder, "recovery.json"),
        JSON.stringify({
          machine,
          node,
          token,
          aliceToken,
          remote,
          container,
          origin,
        }),
        { mode: 0o600 },
      );
      host = node.settings.server;
      assert.match(host!, /^[a-f0-9]+\.n\.palsproxy\.revol\.one$/);
      evidence.node_id = node.node_id;
      evidence.hostname = host;
      await save();
      await share("circle");
      const base = "/machines/" + machine.id + "/nodes/" + node.node_id;
      await wait("DNS and trusted certificate loading", async () => {
        const observation = await api(
          "/machines/" + machine.id + "/certificates",
        );
        const current = observation.items.find(
          (n: any) => n.node_id === node.node_id,
        );
        if (
          current?.validity === "valid" &&
          current.observation_state === "current"
        ) {
          evidence.certificate = current.certificate;
          return true;
        }
        const tasks = await api(base + "/certificate-tasks");
        evidence.task = tasks.task ? { state: tasks.task.state, request_id: tasks.task.request_id } : null;
        await save();
        return false;
      });
      // Keep the existing project node running during DNS/ACME preparation.
      // Its non-auto-remove container is restarted in finally, including failures.
      const original = JSON.parse(await ssh(
        "docker inspect --format '{{json .}}' palsproxy-test-managed",
      ));
      assert.equal(original.HostConfig.AutoRemove, false);
      assert.equal(original.State.Running, true);
      await ssh(`docker rm -f ${container} >/dev/null`);
      borrowedPublicPort = true;
      await ssh("docker stop palsproxy-test-managed >/dev/null");
      await ssh(
        `docker run -d --pull=never --name ${container} -p 443:53383/tcp --read-only --cap-drop ALL --security-opt no-new-privileges --memory 384m --cpus 0.5 --env PALSPROXY_PANEL_ORIGIN=${origin} --mount type=bind,src=${remote},dst=/state --entrypoint /state/agent ${image} managed --config /state/managed.json >/dev/null`,
      );
      const subscription = await api(
        "/subscriptions",
        "POST",
        {
          name: "RPC Trojan client",
          target: "sing-box",
          inputs: [
            {
              source_id: machine.id,
              required: true,
              selector: { mode: "all" },
            },
          ],
        },
        undefined,
        aliceToken,
      );
      const secret = await api(
        "/subscriptions/" + subscription.id + "/links/default/secret",
        "GET",
        undefined,
        undefined,
        aliceToken,
      );
      const downloadPath = new URL(secret.url).pathname;
      let config = "";
      await wait("subscription available after listener restart", async () => {
        const response = await cloud!.api(downloadPath);
        if (response.status === 409) {
          const value = await response.json() as { error?: { code?: string } };
          assert.equal(value.error?.code, "subscription_required_source");
          return false;
        }
        assert.equal(response.status, 200);
        config = await response.text();
        return true;
      }, 180000);
      client = await startSingBox(
        process.env.PALSPROXY_TEST_SING_BOX ??
          "/private/tmp/sing-box-1.14.4-darwin-arm64/sing-box",
        resolve(folder, "client"),
        config,
      );
      const clientConfig = JSON.parse(
          await readFile(resolve(folder, "client/config.json"), "utf8"),
        ),
        proxy = "http://127.0.0.1:" + clientConfig.inbounds[0].listen_port;
      const transfer = () =>
        run(
          "curl",
          [
            "--silent",
            "--show-error",
            "--fail",
            "--max-time",
            "30",
            "--noproxy",
            "",
            "--proxy",
            proxy,
            "https://www.cloudflare.com/cdn-cgi/trace",
          ],
          { timeout: 35000, maxBuffer: 65536 },
        );
      await wait("public Trojan ready", async () => {
        try {
          const exitIP = (await transfer()).stdout.match(/^ip=(.+)$/m)?.[1];
          assert.ok(["5.223.87.185", "2a01:4ff:2f0:169f::1"].includes(exitIP ?? ""));
          return true;
        } catch { return false; }
      }, 180000);
      evidence.trusted_public_trojan = true;
      await phase("public Trojan connection");
      await wait(
        "usage report",
        async () => {
          const usage = await api("/machines/" + machine.id + "/usage");
          return usage.items.some(
            (r: any) =>
              r.member_id === alice &&
              BigInt(r.upload_bytes) > 0n &&
              BigInt(r.download_bytes) > 0n,
          );
        },
        180000,
      );
      await share("private");
      assert.notEqual((await cloud.api(downloadPath)).status, 200);
      await wait(
        "shared credential revoked",
        async () => {
          try {
            await transfer();
            return false;
          } catch {
            return true;
          }
        },
        180000,
      );
      evidence.sharing_revoked = true;
      const detail = await api(base),
        impact = await api(base + "/archive-impact");
      await api(
        base + "/archive",
        "POST",
        { node_revision: detail.node.revision, retain_dns_records: false },
        detail.machine_revision,
      );
      evidence.archived = true;
      await wait(
        "automatic DNS cleanup",
        async () => {
          const current = await api(base);
          return current.node.site_dns?.state === "cleaned";
        },
        240000,
      );
      evidence.dns_cleaned = true;
      void impact;
      evidence.passed = true;
      await phase("completed");
    } catch (error) {
      evidence.failure = error instanceof Error
        ? error.message.startsWith("Command failed") ? "remote command failed" : error.message
        : "unexpected test failure";
      await save();
      throw error;
    } finally {
      await client?.close();
      try {
        if (remoteCreated)
          await ssh(`docker rm -f ${container} >/dev/null 2>&1 || true`);
      } finally {
        if (borrowedPublicPort) {
          await ssh("docker start palsproxy-test-managed >/dev/null");
          assert.equal(await ssh("docker inspect --format '{{.State.Running}}' palsproxy-test-managed"), "true");
          evidence.original_container_restored = true;
          await save();
        }
      }
      // Do not erase pending external operation evidence if the lifecycle failed.
      if (host && !evidence.dns_cleaned) {
        preserve = true;
        evidence.cleanup_pending = true;
        await save();
        throw Error(
          "Node cloud lifecycle incomplete; preserve Worker and private manifest for recovery",
        );
      }
      if (remoteCreated) {
        await ssh(`rm -rf ${remote}`);
        evidence.agent_removed = true;
      }
      await cloud?.dispose();
      await rm(resolve(root, "account.json"), { force: true });
      for (const name of ["recovery.json", "managed.json"])
        await rm(resolve(folder, name), { force: true });
      await rm(resolve(folder, "client"), { recursive: true, force: true });
      await save();
    }
  },
);

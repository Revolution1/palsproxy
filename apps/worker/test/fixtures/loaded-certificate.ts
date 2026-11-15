import { seedHeartbeat } from "./observation.ts";
import { issued } from "./issued-certificate.ts";
import { CertificateWorkflowRunner } from "../../src/services/certificate-workflow-runner.ts";
import { AgentIssuedCertificatesRepository } from "../../src/repositories/agent-issued-certificates.ts";
import { AgentPresenceRepository } from "../../src/repositories/agent-presence.ts";
const issuer = {
  CERTIFICATE_ISSUER_ORIGIN: "https://issuer.example.invalid",
  CERTIFICATE_ISSUER_ID: "00000000-0000-4000-8000-000000000009",
  CERTIFICATE_ISSUER_MODE: "external-test", CERTIFICATE_ISSUER_TOKEN: "issuer-test-token-".repeat(4),
  CERTIFICATE_ISSUER_ACCOUNT_URL:
    "https://acme-staging-v02.api.letsencrypt.org/acme/acct/1",
  CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256: "a".repeat(64),
};
export async function loaded(t: Parameters<typeof issued>[0], runtime = false, options: Parameters<typeof issued>[2] = {}) {
  const x = await issued(t, runtime, { ...options, issuer: {...issuer,...options.issuer} }),
    runner = new CertificateWorkflowRunner(x.env),
    id = x.input.request_id;
  await runner.repo.start(
    x.p,
    {
      ...x.input,
      machine_id: x.machine,
      node_id: x.node.node_id,
      server_name: x.node.settings.server_name,
    },
    runner.issuer.binding(),
    true,
  );
  for (let i = 0; i < 6; i++) await runner.runPending();
  await new AgentIssuedCertificatesRepository(x.env.DB).received(
    x.hash,
    x.machine,
    id,
    {
      request_id: id,
      csr_sha256: x.certificate.csr_sha256,
      fingerprint_sha256: x.certificate.fingerprint_sha256,
    },
  );
  await runner.runPending();
  await reportLoaded(x);
  await runner.runPending();
  return { ...x, runner };
}

export async function reportLoaded(
  x: Awaited<ReturnType<typeof issued>>,
  certificate = x.certificate,
) {
  const machine = await (
      await x.f.request(`/machines/${x.machine}`, "alice")
    ).json(),
    members = await x.f.db
      .prepare(
        "SELECT member_id FROM node_version_members WHERE node_id=? AND revision=?",
      )
      .bind(x.node.node_id, x.input.node_revision)
      .all<{ member_id: string }>();
  const now = Date.now(),
    sampled = new Date(now).toISOString(),
    boot = crypto.randomUUID();
  const heartbeat = {
    boot_id: boot,
    sequence: 1,
    applied_revision: machine.desired_revision,
    sampled_at: sampled,
    agent_version: "renewal-test",
    core_state: "running",
  };
  await seedHeartbeat(x.f.db,x.machine,JSON.stringify(heartbeat),sampled);
  await new AgentPresenceRepository(x.env.DB).receive(
    x.hash,
    {
      boot_id: boot,
      sequence: 1,
      applied_revision: machine.desired_revision,
      sampled_at: sampled,
      coverage: "core_excludes_loopback",
      nodes: [
        {
          node_id: x.node.node_id,
          revision: x.input.node_revision,
          members: members.results.map((m) => ({ ...m, active_ips: 0 })),
          certificate: {
            fingerprint_sha256: certificate.fingerprint_sha256,
            issued_request: {
              request_id: certificate.request_id,
              csr_sha256: certificate.csr_sha256,
            },
            server_name: certificate.server_name,
            not_before: certificate.not_before,
            not_after: certificate.not_after,
            trust_store: "local",
            reload_state: "loaded",
          },
        },
      ],
    },
    now,
  );
}

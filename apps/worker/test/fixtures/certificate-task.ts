import "reflect-metadata";
import {certificateEnvironmentSchema} from "@palsproxy/contracts";
import { circleFixture } from "./circle.ts";
import { sharedManagedSource } from "./managed-record.ts";
import { CertificateTasksService } from "../../src/services/certificate-tasks.ts";
import { DNSConnectionsService } from "../../src/services/dns-connections.ts";
import { digest } from "../../src/services/setup.ts";
import {
  Pkcs10CertificateRequestGenerator,
  SubjectAlternativeNameExtension,
} from "@peculiar/x509";
import type { Principal } from "../../src/services/principal.ts";
export async function fixture(
  t: Parameters<typeof circleFixture>[0],
  runtime = false,
  options: Parameters<typeof circleFixture>[1] = {},
) {
  const f = await circleFixture(t, { ...options, runtime }),
    machine = await sharedManagedSource(f);
  const node = (
    await (await f.request(`/machines/${machine}/nodes`, "alice")).json()
  ).items[0];
  const p: Principal = {
    id: f.ids.alice,
    kind: "session",
    role: "member",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: Math.floor(Date.now() / 1000),
  };
  const dns = await new DNSConnectionsService(f.env, p).create(
    {
      name: "Certificates",
      provider: "cloudflare",
      zone_id: "a".repeat(32),
      zone_name: "example.invalid",
      names: ["example.invalid"],
      token: "test-only-dns-credential-123456789",
    },
    "certificate-task-dns",
  );
  const token = "pm_" + "f".repeat(64);
  const hash = await digest(token);
  await f.db
    .prepare(
      "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,unixepoch())",
    )
    .bind(crypto.randomUUID(), machine, hash)
    .run();
  const input = {
    request_id: crypto.randomUUID(),
    node_revision: node.revision,
    connection_id: dns.id,
    connection_revision: 1,
    environment: certificateEnvironmentSchema.parse(options.issuer?.CERTIFICATE_ISSUER_ENVIRONMENT ?? "staging"),
  };
  const svc = new CertificateTasksService(f.env);
  return { f, machine, node, p, dns, hash, token, input, svc };
}
export async function csr(intent: any) {
  const keys = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign", "verify"],
  );
  const request = await Pkcs10CertificateRequestGenerator.create(
    {
      keys,
      signingAlgorithm: { name: "ECDSA", hash: "SHA-256" },
      extensions: [
        new SubjectAlternativeNameExtension([
          { type: "dns", value: intent.server_name },
        ]),
      ],
    },
    crypto,
  );
  return {
    request_id: intent.request_id,
    machine_id: intent.machine_id,
    node_id: intent.node_id,
    node_revision: intent.node_revision,
    server_name: intent.server_name,
    csr_pem: request.toString("pem"),
    csr_sha256: Buffer.from(
      await crypto.subtle.digest("SHA-256", request.rawData),
    ).toString("hex"),
  };
}

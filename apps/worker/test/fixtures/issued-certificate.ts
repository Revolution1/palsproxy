import { ready } from "./certificate-dns.ts";
import { CertificateChallengeOperationsRepository } from "../../src/repositories/certificate-challenge-operations.ts";
import { CertificateIssuanceOperationsRepository } from "../../src/repositories/certificate-issuance-operations.ts";
export async function issued(t: Parameters<typeof ready>[0], actual = false, options:Parameters<typeof ready>[2]={}) {
  const x = await ready(t, actual, options);
  const { challenge_url, challenge_state, name, value, ...proof } =
    x.receipt.proof;
  const valid = {
    ...x.receipt,
    proof: { ...proof, authorization_state: "valid" },
  };
  await x.repo.prepare(x.p, x.input.request_id, valid);
  const challenges = new CertificateChallengeOperationsRepository(x.env.DB);
  await challenges.prepare(x.p, x.input.request_id);
  await challenges.recordValid(x.input.request_id, valid);
  const repo = new CertificateIssuanceOperationsRepository(x.env.DB);
  await repo.prepare(x.p, x.input.request_id);
  await repo.claim(x.p, x.input.request_id);
  const { proof: _, ...order } = valid;
  const certificate = {
    request_id: proof.request_id,
    machine_id: proof.machine_id,
    node_id: proof.node_id,
    node_revision: proof.node_revision,
    server_name: proof.server_name,
    csr_sha256: order.csr_sha256,
    order_url: order.order_url,
    certificate_url: new URL(order.order_url).origin+"/acme/cert/1",
    chain_pem: "-----BEGIN CERTIFICATE-----\nYWJj\n-----END CERTIFICATE-----\n",
    fingerprint_sha256: "b".repeat(64),
    not_before: "2026-11-05T00:00:00Z",
    not_after: "2026-12-05T00:00:00Z",
  };
  await repo.recordIssued(x.input.request_id, {
    ...order,
    issuance_state: "issued",
    certificate,
  });
  return { ...x, certificate };
}

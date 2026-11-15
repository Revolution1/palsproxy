import { observations } from "./native-acme-observations.ts";
import { NativeAcmeChallenges } from "../../src/services/native-acme-challenges.ts";
import { CertificateDNSPreparationsService } from "../../src/services/certificate-dns-preparations.ts";
import { CertificateTXTOperationsRepository } from "../../src/repositories/certificate-txt-operations.ts";
import { CertificateChallengeOperationsService } from "../../src/services/certificate-challenge-operations.ts";
import { DNSConnectionsService } from "../../src/services/dns-connections.ts";
export async function setup(t: Parameters<typeof observations>[0]) {
  const f = await observations(t);
  const prepared = await new CertificateDNSPreparationsService(f.f.env, f.observer).prepare(f.p, f.machine, f.node.node_id, f.claim.request_id);
  const txt = new CertificateTXTOperationsRepository(f.f.env.DB);
  const grant = await new DNSConnectionsService(f.f.env, f.p).providerGrant(f.dns.id, 1);
  await txt.prepare(f.p, f.claim.request_id, grant.zone_id);
  await txt.claim(f.p, f.claim.request_id);
  await txt.recordPresent(f.claim.request_id, { id: "b".repeat(32), name: prepared.receipt.proof.name, type: "TXT", content: prepared.receipt.proof.value, ttl: 60, proxied: false, version: "v1" });
  const native = new NativeAcmeChallenges(f.native, f.observer.resolver);
  const service = new CertificateChallengeOperationsService(f.f.env, native);
  const args = [f.p, f.machine, f.node.node_id, f.claim.request_id] as const;
  return { ...f, native, service, args, challengeClaim: { ...f.claim, proof: prepared.receipt.proof } };
}


import { fixture, csr } from "./certificate-task.ts";
import { CertificateOrdersRepository } from "../../src/repositories/certificate-orders.ts";
import { CertificateDNSPreparationsRepository } from "../../src/repositories/certificate-dns-preparations.ts";
const stagingBinding = {
  issuer_origin: "https://issuer.example.invalid",
  issuer_id: "00000000-0000-4000-8000-000000000009",
  account_url: "https://acme-staging-v02.api.letsencrypt.org/acme/acct/1",
  account_key_sha256: "a".repeat(64),
};
export async function ready(t: Parameters<typeof fixture>[0], actual = false, options:Parameters<typeof fixture>[2]={}) {
  const data = await fixture(t, actual, options);
  const binding={...stagingBinding,account_url:options.issuer?.CERTIFICATE_ISSUER_ACCOUNT_URL ?? stagingBinding.account_url};
  const origin=new URL(binding.account_url).origin;
  const task = await data.svc.create(
    data.p,
    data.machine,
    data.node.node_id,
    data.input,
  );
  await data.svc.submitCSR(data.hash, await csr(task));
  const orders = new CertificateOrdersRepository(data.f.env.DB);
  await orders.prepare(data.p, data.input.request_id, binding);
  const claim = await orders.claim(data.p, data.input.request_id);
  const orderURL = origin+"/acme/order/1";
  await orders.recordCreated(data.input.request_id, claim.claim_id, orderURL);
  const receipt = {
    ...binding,
    claim_id: claim.claim_id,
    request_id: claim.request_id,
    csr_sha256: claim.csr_sha256,
    state: "order_known",
    order_url: orderURL,
    proof: {
      request_id: task.request_id,
      machine_id: task.machine_id,
      node_id: task.node_id,
      node_revision: task.node_revision,
      server_name: task.server_name,
      order_url: orderURL,
      authorization_url:
        origin+"/acme/authz/1",
      authorization_state: "pending",
      challenge_url:
        origin+"/acme/chall/1",
      challenge_state: "pending",
      name: "_acme-challenge." + task.server_name,
      value: "a".repeat(43),
    },
  };
  const env = {
    ...data.f.env,
    CERTIFICATE_ISSUER_ORIGIN: binding.issuer_origin,
    CERTIFICATE_ISSUER_ID: binding.issuer_id,
    CERTIFICATE_ISSUER_ACCOUNT_URL: binding.account_url,
    CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256: binding.account_key_sha256,
    CERTIFICATE_ISSUER_MODE: "external-test", CERTIFICATE_ISSUER_TOKEN: "issuer-test-token-".repeat(4),
  };
  return {
    ...data,
    env,
    receipt,
    repo: new CertificateDNSPreparationsRepository(env.DB),
  };
}

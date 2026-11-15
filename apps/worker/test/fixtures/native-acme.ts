import assert from "node:assert/strict";
import { generateKeyPair, exportJWK } from "jose";
import { fixture, csr } from "./certificate-task.ts";
import { CertificateOrdersRepository } from "../../src/repositories/certificate-orders.ts";
import { AcmeClient } from "../../src/adapters/acme-client.ts";
import { NativeAcmeOrders } from "../../src/services/native-acme-orders.ts";
export const origin = "https://acme-staging-v02.api.letsencrypt.org";
export async function ready(t: Parameters<typeof fixture>[0], loseResponse = false, responder?: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const data = await fixture(t);
  const task = await data.svc.create(data.p, data.machine, data.node.node_id, data.input);
  await data.svc.submitCSR(data.hash, await csr(task));
  const pair = await generateKeyPair("ES256", { extractable: true });
  const exported = await exportJWK(pair.privateKey);
  const raw = { kty: exported.kty, crv: exported.crv, x: exported.x, y: exported.y, d: exported.d };
  const calls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input); calls.push(url);
    if (url.endsWith("/directory")) return Response.json({ newNonce: origin + "/nonce", newAccount: origin + "/account", newOrder: origin + "/order" });
    if (url.endsWith("/nonce")) return new Response(null, { headers: { "replay-nonce": "abcdefghijklmnopqrstuvwxyz012345" } });
    if (url.endsWith("/account")) return Response.json({ status: "valid" }, { headers: { location: origin + "/acme/acct/1" } });
    if (responder && url !== origin + "/order") return responder(url, init);
    assert.equal(url, origin + "/order");
    // The durable native journal must predate the first mutating CA request.
    const saved = await data.f.env.DB!.prepare("SELECT state FROM certificate_native_orders WHERE request_id=?").bind(task.request_id).first();
    assert.equal(saved?.state, "submitted");
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(JSON.parse(Buffer.from(body.payload, "base64url").toString()), { identifiers: [{ type: "dns", value: task.server_name }] });
    if (loseResponse) throw new Error("simulated lost newOrder response");
    return Response.json({ status: "pending", identifiers: [{ type: "dns", value: task.server_name }], authorizations: [origin + "/authz/1"], finalize: origin + "/finalize/1" }, { status: 201, headers: { location: origin + "/acme/order/1" } });
  };
  const client = await AcmeClient.fromKey("staging", raw, fetcher);
  const pins = { issuer_origin: "https://native-worker.example.test", issuer_id: crypto.randomUUID(), account_url: origin + "/acme/acct/1", account_key_sha256: client.accountKeySHA256 };
  const repo = new CertificateOrdersRepository(data.f.env.DB);
  await repo.prepare(data.p, task.request_id, pins);
  const claim = await repo.claim(data.p, task.request_id);
  return { ...data, client, pins, claim, calls, fetcher, accountJWK: JSON.stringify(raw), native: new NativeAcmeOrders(data.f.env.DB!, client, pins) };
}


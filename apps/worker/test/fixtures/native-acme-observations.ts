import assert from "node:assert/strict";
import { ready, origin } from "./native-acme.ts";
import { NativeAcmeObservations } from "../../src/services/native-acme-observations.ts";
import { CertificateTXTResolver } from "../../src/adapters/certificate-txt-resolver.ts";
import { CertificateOrderExecutionService } from "../../src/services/certificate-order-execution.ts";
export async function observations(t: Parameters<typeof ready>[0]) {
  const state = { order: "pending", auth: "pending", challenge: "pending", expires: undefined as string | undefined, name: "", challengeCount: 1, visible: true, lostAccept: false, accepts: 0, chain: "", finalizes: 0, lostFinalize: false };
  const f = await ready(t, false, async (url, init) => {
    if (url === origin + "/chall/1") {
      assert.deepEqual(JSON.parse(Buffer.from(JSON.parse(String(init?.body)).payload,"base64url").toString()), {});
      const saved = await f.f.env.DB!.prepare("SELECT receipt_json FROM certificate_native_actions WHERE request_id=? AND kind='challenge'").bind(f.claim.request_id).first<{receipt_json:string}>();
      assert.equal(JSON.parse(saved!.receipt_json).acceptance_state,"submitted");
      state.accepts++;
      if(state.lostAccept) throw new Error("lost CA acceptance response");
      return Response.json({type:"dns-01",url,status:"processing"});
    }
    if (url === origin + "/finalize/1") {
      const payload=JSON.parse(Buffer.from(JSON.parse(String(init?.body)).payload,"base64url").toString());
      assert.equal(payload.csr,Buffer.from(f.claim.csr_pem.replace(/-----[^-]+-----|\s/g,""),"base64").toString("base64url"));
      const saved=await f.f.env.DB!.prepare("SELECT receipt_json FROM certificate_native_actions WHERE request_id=? AND kind='issuance'").bind(f.claim.request_id).first<{receipt_json:string}>();
      assert.equal(JSON.parse(saved!.receipt_json).issuance_state,"submitted");
      state.finalizes++; state.order="valid";
      if(state.lostFinalize)throw new Error("lost finalize reply");
      return Response.json({status:"valid",identifiers:[{type:"dns",value:state.name}],authorizations:[origin+"/authz/1"],finalize:origin+"/finalize/1",certificate:origin+"/cert/1"});
    }
    assert.equal(JSON.parse(String(init?.body)).payload, "");
    if(url===origin+"/cert/1")return new Response(state.chain,{headers:{"content-type":"application/pem-certificate-chain"}});
    if (url === origin + "/acme/order/1") return Response.json({
      status: state.order, identifiers: [{ type: "dns", value: state.name }],
      authorizations: [origin + "/authz/1"], finalize: origin + "/finalize/1",
      ...(state.expires ? { expires: state.expires } : {}), ...(state.order === "valid" ? {certificate:origin+"/cert/1"} : {}),
    });
    assert.equal(url, origin + "/authz/1");
    return Response.json({ status: state.auth, identifier: { type: "dns", value: state.name }, challenges: state.challengeCount ? [{ type: "dns-01", url: origin + "/chall/1", status: state.challenge, token: "abcdefghijklmnopqrstuvwxyz012345" }] : [] });
  });
  state.name = f.claim.server_name;
  await new CertificateOrderExecutionService(f.f.env, f.native).retry(f.p, f.claim.request_id);
  let queries = 0;
  let value = "";
  const resolver = new CertificateTXTResolver(async () => {
    queries++;
    return Response.json({ Status: 0, TC: false, AD: true, CD: false,
      Question: [{ name: "_acme-challenge." + state.name, type: 16 }],
      Answer: state.visible ? [{ name: "_acme-challenge." + state.name, type: 16, TTL: 120, data: JSON.stringify(value) }] : [],
    });
  });
  const observer = new NativeAcmeObservations(f.native, resolver);
  value = (await observer.dns(f.claim, origin + "/acme/order/1")).proof.value!;
  return { ...f, state, observer, queries: () => queries };
}


import {AgentConfigService} from "../src/services/agent-configs.ts";
import {digest} from "../src/services/setup.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { createPrivateKey, createPublicKey } from "node:crypto";
import { circleFixture } from "./fixtures/circle.ts";
import { unseal } from "../src/crypto/secrets.ts";
import { privateNodeConfigSchema } from "@palsproxy/contracts";
import { projectManagedNode } from "../../../packages/subscriptions/src/managed.ts";
import { renderMihomo } from "../../../packages/subscriptions/src/render.ts";

for(const protocol of ["vless","trojan"])test(protocol+" Reality Worker creation retains encrypted identity, exposes only public projection and rotates after TLS", async t => {
 const f = await circleFixture(t, {runtime:true});
 const machineResponse = await f.request('/machines','alice','POST',{name:'Reality lifecycle'});
 assert.equal(machineResponse.status,201);
 const machine = await machineResponse.json();
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machine.id).run();
 const settings = {protocol,security:'reality',listen:'127.0.0.1',port:8443,server:'node.example.invalid',server_port:443,server_name:'target.example.invalid',...(protocol==='vless'?{flow:'xtls-rprx-vision'}:{}),reality_target:'target.example.invalid:443',reality_short_id:'0123456789abcdef'};
 const response = await f.request(`/machines/${machine.id}/nodes`,'alice','POST',{name:'Reality',settings},{'If-Match':'"1"'});
 assert.equal(response.status,201);
 const created = await response.json();
 async function readPrivate() {
  const row = await f.db.prepare('SELECT revision,config_ciphertext FROM node_config_versions WHERE node_id=? ORDER BY revision DESC LIMIT 1').bind(created.node_id).first<{revision:number;config_ciphertext:string}>();
  return privateNodeConfigSchema.parse(JSON.parse(await unseal(f.env.DATA_ENCRYPTION_KEY,row!.config_ciphertext,`node:${created.node_id}:${row!.revision}`)));
 }
 const first = await readPrivate();
 assert(first.reality_private_key && first.reality_public_key);
 const publicKey = createPublicKey(createPrivateKey({key:{kty:'OKP',crv:'X25519',d:first.reality_private_key,x:first.reality_public_key},format:'jwk'})).export({format:'jwk'});
 assert.equal(publicKey.x,first.reality_public_key);
 assert(!JSON.stringify(created).includes(first.reality_private_key));
 assert.equal((await(await f.request(`/machines/${machine.id}/certificates`,'alice')).json()).items.length,0);
 const projection = projectManagedNode({source_id:machine.id,node_id:created.node_id,machine_id:machine.id,revision:first.revision,name:'Reality',config:first},f.ids.alice);
 assert(projection);
 const rendered = renderMihomo([projection]);
 assert(rendered.includes(first.reality_public_key));
 assert(!rendered.includes(first.reality_private_key));
 assert(!rendered.includes(settings.reality_target));
 assert.equal(projectManagedNode({source_id:machine.id,node_id:created.node_id,machine_id:machine.id,revision:first.revision,name:'Reality',config:first},f.ids.bob),null);
 async function update(next:Record<string,unknown>) {
  const detail = await(await f.request(`/machines/${machine.id}/nodes/${created.node_id}`,'alice')).json();
  const changed = await f.request(`/machines/${machine.id}/nodes/${created.node_id}`,'alice','PUT',{name:'Edited Reality',node_revision:detail.node.revision,settings:next},{'If-Match':`"${detail.machine_revision}"`});
  assert.equal(changed.status,200);
 }
 await update({...settings,server_port:8443});
 assert.equal((await readPrivate()).reality_private_key,first.reality_private_key);
 const {security,reality_target,reality_short_id,...tls} = settings;
 await update({...tls,security:'tls',certificate_ref:'main'});
 const plain = await readPrivate();
 assert.equal(plain.reality_private_key,undefined);
 assert.equal(plain.reality_public_key,undefined);
 const token="pm_"+"f".repeat(64);
 await f.db.prepare("INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)").bind(crypto.randomUUID(),machine.id,await digest(token)).run();
 const wire = await new AgentConfigService(f.env).read("Bearer "+token);
 assert.equal(wire.nodes[0].settings.protocol,protocol);
 assert(!JSON.stringify(wire).includes("security"));
 await update(settings);
 const restored = await readPrivate();
 assert.notEqual(restored.reality_private_key,first.reality_private_key);
 assert.notEqual(restored.reality_public_key,first.reality_public_key);
 assert.equal(restored.members[0].password,first.members[0].password);
});

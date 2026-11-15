import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { circleFixture } from "../fixtures/circle.ts";
import { MachineRepository } from "../../src/repositories/machines.ts";
import { NodeConfigService } from "../../src/services/node-configs.ts";
import { digest } from "../../src/services/setup.ts";
import type { Principal } from "../../src/services/principal.ts";

test("real Go sender delivers and deduplicates usage through Worker HTTP",async(t)=>{
 const f=await circleFixture(t,{runtime:true}),machine=crypto.randomUUID(),token='pm_'+'f'.repeat(64);
 const p:Principal={id:f.ids.alice,role:'member',kind:'session',hash:await digest(f.cookies.alice.split('=')[1]),created_at:100};
 await new MachineRepository(f.db).create(p,machine,{name:'integration'});
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machine).run();
 const node=await new NodeConfigService(f.env,p).create(machine,1,{name:'node',settings:{protocol:'trojan',listen:'127.0.0.1',port:8443,server:'node.example.invalid',server_port:8443,server_name:'node.example.invalid',certificate_ref:'main'},member_ids:[f.ids.alice]});
 await f.db.prepare('INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)').bind(crypto.randomUUID(),machine,await digest(token)).run();
 await promisify(execFile)('go',['test','-count=1','-run','^TestUsageWorkerIntegration$','./internal/control'],{cwd:fileURLToPath(new URL('../../../agent/',import.meta.url)),env:{...process.env,PALSPROXY_USAGE_INTEGRATION:'1',PALSPROXY_TEST_ORIGIN:f.runtimeURL!,PALSPROXY_TEST_MACHINE_TOKEN:token,PALSPROXY_TEST_NODE:node.node_id,PALSPROXY_TEST_MEMBER:f.ids.alice},timeout:60000,maxBuffer:1024*1024});
 assert.equal(await f.db.prepare('SELECT count(*) AS n FROM node_usage_batches').first('n'),1);
 const delta=await f.db.prepare('SELECT upload_bytes,download_bytes FROM node_usage_delta_observations').first<{upload_bytes:string;download_bytes:string}>();
 assert.equal(delta!.upload_bytes,'9007199254740993');assert.equal(delta!.download_bytes,'42');
});

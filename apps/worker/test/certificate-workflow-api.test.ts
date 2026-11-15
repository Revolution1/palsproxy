import test from 'node:test';import assert from 'node:assert/strict';
import {fixture} from './fixtures/certificate-task.ts';
import {certificateWorkflowResponseSchema} from '@palsproxy/contracts';
const issuer={CERTIFICATE_ISSUER_ORIGIN:'https://issuer.example.invalid',CERTIFICATE_ISSUER_ID:'00000000-0000-4000-8000-000000000009',CERTIFICATE_ISSUER_MODE: "external-test", CERTIFICATE_ISSUER_TOKEN:'issuer-test-token-'.repeat(4),CERTIFICATE_ISSUER_ACCOUNT_URL:'https://acme-staging-v02.api.letsencrypt.org/acme/acct/1',CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256:'a'.repeat(64)};
test('automatic certificate HTTP start, safe status, replay and revision-bound recovery share authorization',async t=>{
 const x=await fixture(t,false,{issuer}),base=`/machines/${x.machine}/nodes/${x.node.node_id}/certificate-tasks`,path=base+'/'+x.input.request_id+'/workflow';
 const key=await x.f.createKey('alice',['machines:read','machines:write','dns:write'],{...x.f.policy,machines:{existing_ids:[x.machine],allow_create:false},dns_connections:{existing_ids:[x.dns.id],allow_create:false}});
 const input={...x.input,deploy:true};const first=await x.f.request(base+'/automatic',key.token,'POST',input);assert.equal(first.status,201);assert.equal(first.headers.get('cache-control'),'no-store');
 const data=certificateWorkflowResponseSchema.parse(await first.json());assert.equal(data.workflow?.state,'active');
 assert.equal((await x.f.request(base+'/automatic',key.token,'POST',input)).status,201);
 assert.equal((await x.f.request(base+'/automatic',key.token,'POST',{...input,deploy:false})).status,409);
 assert.equal((await x.f.request(path,'bob')).status,404);assert.equal((await x.f.request(path,key.token)).status,404);
 const status=await x.f.request(path,'alice');assert.equal(status.status,200);const safe=JSON.stringify(await status.json());for(const secret of ['lease_token','issuer_origin','account_key_sha256','csr_pem','token_sealed'])assert(!safe.includes(secret));
 await x.f.db.prepare("UPDATE certificate_workflows SET state='attention',last_error='stage_budget_exhausted' WHERE request_id=?").bind(x.input.request_id).run();
 const resume=await x.f.request(path+'/resume',key.token,'POST',{}, {'If-Match':'"1"'});assert.equal(resume.status,200);
 assert.equal((await resume.json()).workflow.revision,2);
 assert.equal((await x.f.request(path+'/resume',key.token,'POST',{}, {'If-Match':'"1"'})).status,409);
 await x.f.db.prepare("UPDATE api_keys SET scopes='[]' WHERE id=?").bind(key.key.id).run();assert.equal((await x.f.request(base+'/automatic',key.token,'POST',input)).status,403);
});

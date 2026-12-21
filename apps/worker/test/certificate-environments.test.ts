import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {certificateIssuerReceiptSchema,certificateIssuedChainSchema} from '@palsproxy/contracts';
import {CertificateIssuer} from './fixtures/external-issuer.ts';
import {CertificateTasksService} from '../src/services/certificate-tasks.ts';
import {CertificateOrdersRepository} from '../src/repositories/certificate-orders.ts';
import {CertificateRenewalsService} from '../src/services/certificate-renewals.ts';
import {fixture,csr} from './fixtures/certificate-task.ts';
import {loaded} from './fixtures/loaded-certificate.ts';
import {migrationStatements} from './fixtures/migration-statements.ts';
const staging='https://acme-staging-v02.api.letsencrypt.org',production='https://acme-v02.api.letsencrypt.org';
const binding={issuer_origin:'https://issuer.example.invalid',issuer_id:'00000000-0000-4000-8000-000000000009',account_url:production+'/acme/acct/1',account_key_sha256:'a'.repeat(64)};

test('production is explicit and task, account and order environments cannot be mixed',async t=>{
 const x=await fixture(t),id=x.input.request_id;
 const prodInput={...x.input,environment:'production'};
 await assert.rejects(x.svc.create(x.p,x.machine,x.node.node_id,prodInput),{code:'invalid_input'});
 const env={...x.f.env,CERTIFICATE_ISSUER_ENVIRONMENT:'production',CERTIFICATE_ISSUER_ORIGIN:binding.issuer_origin,CERTIFICATE_ISSUER_ID:binding.issuer_id,CERTIFICATE_ISSUER_MODE: "external-test", CERTIFICATE_ISSUER_TOKEN:'test-issuer-token-'.repeat(3),CERTIFICATE_ISSUER_ACCOUNT_URL:binding.account_url,CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256:binding.account_key_sha256};
 assert.equal(new CertificateIssuer(env).binding().account_url,binding.account_url);
 assert.throws(()=>new CertificateIssuer({...env,CERTIFICATE_ISSUER_ENVIRONMENT:undefined}).binding());
 assert.throws(()=>new CertificateIssuer({...env,CERTIFICATE_ISSUER_ACCOUNT_URL:staging+'/acme/acct/1'}).binding());
 const svc=new CertificateTasksService(env),task=await svc.create(x.p,x.machine,x.node.node_id,prodInput);
 assert.equal(task.environment,'production');
 await svc.submitCSR(x.hash,await csr(task));
 const repo=new CertificateOrdersRepository(x.f.db);
 await assert.rejects(repo.prepare(x.p,id,{...binding,account_url:staging+'/acme/acct/1'}));
 await repo.prepare(x.p,id,binding);const claim=await repo.claim(x.p,id);
 await assert.rejects(repo.recordCreated(id,claim.claim_id,staging+'/acme/order/1'));
 await repo.recordCreated(id,claim.claim_id,production+'/acme/order/1');
 assert.equal((await repo.read(x.p,id)).order_url,production+'/acme/order/1');
 const receipt={...binding,request_id:id,claim_id:claim.claim_id,csr_sha256:claim.csr_sha256,state:'order_known',order_url:production+'/acme/order/1'};
 assert(certificateIssuerReceiptSchema.safeParse(receipt).success);
 assert(!certificateIssuerReceiptSchema.safeParse({...receipt,order_url:staging+'/acme/order/1'}).success);
 const chain={request_id:id,machine_id:x.machine,node_id:x.node.node_id,node_revision:1,server_name:task.server_name,csr_sha256:'a'.repeat(64),order_url:production+'/acme/order/1',certificate_url:staging+'/acme/cert/1',chain_pem:'-----BEGIN CERTIFICATE-----\nYWJj\n-----END CERTIFICATE-----\n',fingerprint_sha256:'a'.repeat(64),not_before:'2026-01-01T00:00:00Z',not_after:'2026-02-01T00:00:00Z'};
 assert(!certificateIssuedChainSchema.safeParse(chain).success);
 assert(certificateIssuedChainSchema.safeParse({...chain,certificate_url:production+'/acme/cert/1'}).success);
});

test('environment migration preserves loaded certificates, renewal foreign keys and authorization triggers',async t=>{
 const x=await loaded(t,false,{migrationsThrough:'0124_site_certificate_authority.sql',extraMigrations:['0129_append_only_heartbeats.sql','0130_compact_transaction_guards.sql','0132_unified_observations.sql','0135_certificate_member_revision.sql','0137_certificate_automatic_renewal.sql','0145_account_sessions.sql','0150_listener_readiness.sql']}),db=x.f.db;
 const svc=new CertificateRenewalsService(x.env);
 await svc.configure(x.p,x.machine,x.node.node_id,{enabled:true,request_id:x.input.request_id,revision:0});
 const tables=['certificate_tasks','certificate_orders','certificate_workflows','certificate_issuance_operations','node_certificate_selections','certificate_renewal_policies'];
 const snapshots=await Promise.all(tables.map(async table=>(await db.prepare('SELECT * FROM '+table+' ORDER BY 1').all()).results));
 await db.prepare("DROP TRIGGER certificate_automatic_renewal").run();
 const before=(await db.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' ORDER BY name").all()).results;
 const statements=migrationStatements(await readFile(new URL('../../../packages/database/migrations/0125_certificate_environments.sql',import.meta.url),'utf8'));
 await db.batch(statements.map(sql=>db.prepare(sql)));
 for(let i=0;i<tables.length;i++)assert.deepEqual((await db.prepare('SELECT * FROM '+tables[i]+' ORDER BY 1').all()).results,snapshots[i],tables[i]);
 assert.deepEqual((await db.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' ORDER BY name").all()).results,before);
 assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
 await assert.rejects(db.prepare("UPDATE certificate_tasks SET environment='production' WHERE id=?").bind(x.input.request_id).run());
 await db.prepare('UPDATE certificate_renewal_policies SET next_run_at=0 WHERE node_id=?').bind(x.node.node_id).run();
 await svc.runPending();
 const child=(await svc.read(x.p,x.machine,x.node.node_id)).policy?.active_request_id;assert(child);
 assert.equal(await db.prepare('SELECT environment FROM certificate_tasks WHERE id=?').bind(child).first('environment'),'staging');
 await db.prepare("UPDATE members SET status='suspended' WHERE id=?").bind(x.p.id).run();
 assert.equal(await db.prepare('SELECT state FROM certificate_renewal_policies WHERE node_id=?').bind(x.node.node_id).first('state'),'attention');
});


test('production renewal preserves environment and does not replace the loaded certificate before delivery',async t=>{
 const x=await loaded(t,false,{issuer:{CERTIFICATE_ISSUER_ENVIRONMENT:'production',CERTIFICATE_ISSUER_ACCOUNT_URL:production+'/acme/acct/1'}}),svc=new CertificateRenewalsService(x.env);
 await svc.configure(x.p,x.machine,x.node.node_id,{enabled:true,request_id:x.input.request_id,revision:0});
 await x.f.db.prepare('UPDATE certificate_renewal_policies SET next_run_at=0 WHERE node_id=?').bind(x.node.node_id).run();
 await Promise.all([svc.runPending(),svc.runPending()]);
 const child=(await svc.read(x.p,x.machine,x.node.node_id)).policy!.active_request_id!;assert(child);
 assert.equal(await x.f.db.prepare('SELECT environment FROM certificate_tasks WHERE id=?').bind(child).first('environment'),'production');
 assert.equal(await x.f.db.prepare('SELECT count(*) AS n FROM certificate_tasks WHERE renewal_node_id=?').bind(x.node.node_id).first('n'),1);
 assert.equal(await x.f.db.prepare('SELECT request_id FROM node_certificate_selections WHERE node_id=?').bind(x.node.node_id).first('request_id'),x.input.request_id);
 const policy=(await svc.read(x.p,x.machine,x.node.node_id)).policy!;
 await svc.configure(x.p,x.machine,x.node.node_id,{enabled:false,request_id:x.input.request_id,revision:policy.revision});
 assert.equal((await x.runner.repo.read(x.p,x.machine,x.node.node_id,child)).authorization_current,false);
});

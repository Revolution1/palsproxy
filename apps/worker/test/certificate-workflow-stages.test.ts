import test from 'node:test';
import assert from 'node:assert/strict';
import {issued} from './fixtures/issued-certificate.ts';
import {CertificateWorkflowsRepository} from '../src/repositories/certificate-workflows.ts';
import {CertificateIssuer} from './fixtures/external-issuer.ts';
import {CertificateChallengeOperationsRepository} from '../src/repositories/certificate-challenge-operations.ts';
import {CertificateIssuanceOperationsService} from '../src/services/certificate-issuance-operations.ts';
test('background challenge and issuance recovery keep exact task and expired-lease boundaries',async t=>{
 const x=await issued(t),repo=new CertificateWorkflowsRepository(x.env.DB),binding=new CertificateIssuer(x.env).binding();
 await repo.start(x.p,{...x.input,machine_id:x.machine,node_id:x.node.node_id,server_name:x.node.settings.server_name},binding,true);
 const a=(await repo.claim(x.input.request_id,binding))!;
 const challenge=new CertificateChallengeOperationsRepository(x.env.DB);
 assert.equal((await challenge.read(a,x.input.request_id)).state,'authorization_valid');
 const service=new CertificateIssuanceOperationsService(x.env);
 assert.equal((await service.execute(a,x.machine,x.node.node_id,x.input.request_id,'recover')).state,'issued');
 await assert.rejects(challenge.read(a,crypto.randomUUID()));
 await repo.release(a,1);
 await assert.rejects(service.execute(a,x.machine,x.node.node_id,x.input.request_id,'retry'));
});

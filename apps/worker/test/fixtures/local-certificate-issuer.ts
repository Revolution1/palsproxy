import assert from 'node:assert/strict';
import {promisify} from 'node:util';import {execFile} from 'node:child_process';import {writeFile,readFile} from 'node:fs/promises';import {join} from 'node:path';import {X509Certificate,createHash} from 'node:crypto';
import {CertificateIssuer} from './external-issuer.ts';
import {certificateOrderClaimSchema,type z} from '@palsproxy/contracts';
import type {Bindings} from '../../src/types.ts';
import type {certificateTXTRecordSchema} from '../../src/domain/certificate-txt.ts';
export const localIssuerSettings={CERTIFICATE_ISSUER_ORIGIN:'https://issuer.example.invalid',CERTIFICATE_ISSUER_ID:'00000000-0000-4000-8000-000000000009',CERTIFICATE_ISSUER_MODE: "external-test", CERTIFICATE_ISSUER_TOKEN:'issuer-test-token-'.repeat(4),CERTIFICATE_ISSUER_ACCOUNT_URL:'https://acme-staging-v02.api.letsencrypt.org/acme/acct/1',CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256:'a'.repeat(64)};
/** Test-only issuer/DNS boundary. Real Agent CSRs are signed by an explicit local CA. */
export function localCertificateIssuer(env:Bindings,dir:string){
 const records=new Map<string,z.infer<typeof certificateTXTRecordSchema>>(),accepted=new Set<string>(),issued=new Map<string,unknown>();
 let creates=0,deletes=0,signatures=0,recoveries=0;
 const ca=join(dir,'certs/cert.pem'),key=join(dir,'certs/key.pem'),exec=promisify(execFile);
 const fetcher=(async(url:URL|string|Request,init?:RequestInit)=>{
  const {proof:ignoredProof,...raw}=JSON.parse(String(init!.body));
  const input=certificateOrderClaimSchema.parse(raw),id=input.request_id,op=new URL(String(url)).pathname.split('/').at(-1)!;
  const order_url=`https://acme-staging-v02.api.letsencrypt.org/acme/order/${id}`;
  const base={issuer_origin:input.issuer_origin,issuer_id:input.issuer_id,account_url:input.account_url,account_key_sha256:input.account_key_sha256,request_id:id,claim_id:input.claim_id,csr_sha256:input.csr_sha256,state:'order_known',order_url};
  const intent={request_id:id,machine_id:input.machine_id,node_id:input.node_id,node_revision:input.node_revision,server_name:input.server_name};
  const proof={...intent,order_url,authorization_url:`https://acme-staging-v02.api.letsencrypt.org/acme/authz/${id}`,authorization_state:'pending',challenge_url:`https://acme-staging-v02.api.letsencrypt.org/acme/chall/${id}`,challenge_state:'pending',name:'_acme-challenge.'+input.server_name,value:'a'.repeat(43)};
  if(op==='create'||op==='lookup')return Response.json(base);
  if(op==='dns')return Response.json({...base,proof});
  if(op==='dns-visibility')return Response.json({...base,proof,visibility:{state:records.has(id)?'visible':'missing',observed_at:Math.floor(Date.now()/1000),ttl:records.has(id)?60:0,dnssec_verified:false}});
  if(op==='challenge-accept'||op==='challenge-lookup'){assert(records.has(id));accepted.add(id);return Response.json({...base,proof,acceptance_state:'valid'});}
  if(op==='authorization'){assert(accepted.has(id));return Response.json({...base,authorization:{...intent,order_url,authorization_url:proof.authorization_url,order_state:'ready',authorization_state:'valid',observed_at:Math.floor(Date.now()/1000),state:'valid'}});}
  if(op==='issue'||op==='issue-recover'){
   assert(accepted.has(id));assert(!records.has(id));
   if(op==='issue-recover')recoveries++;
   if(!issued.has(id)){
    assert.equal(op,'issue','Recovery must not create an unknown certificate');signatures++;
    const csr=join(dir,id+'.csr'),cert=join(dir,id+'.pem'),extensions=join(dir,id+'.ext');
    await writeFile(csr,input.csr_pem,{mode:0o600});await writeFile(extensions,`basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:${input.server_name}\n`);
    await exec('openssl',['x509','-req','-in',csr,'-CA',ca,'-CAkey',key,'-set_serial',String(signatures+100),'-days','1','-extfile',extensions,'-out',cert]);
    const chain_pem=await readFile(cert,'utf8'),leaf=new X509Certificate(chain_pem);
    issued.set(id,{...base,issuance_state:'issued',certificate:{...intent,csr_sha256:input.csr_sha256,order_url,certificate_url:`https://acme-staging-v02.api.letsencrypt.org/acme/cert/${id}`,chain_pem,fingerprint_sha256:createHash('sha256').update(leaf.raw).digest('hex'),not_before:new Date(leaf.validFrom).toISOString(),not_after:new Date(leaf.validTo).toISOString()}});
    // Lose the first receipt after issuance; the next request must recover the same result.
    return new Response('',{status:503});
   }
   return Response.json(issued.get(id));
  }
  throw Error('Unexpected local issuer operation '+op);
 }) as typeof fetch;
 const provider={
  async certificateTXTSnapshot(name:string,id:string){const record=records.get(id);return {name:'_acme-challenge.'+name,records:record?[record]:[],marked:new Set(record?[record.id]:[])};},
  async recoverCertificateTXT(_name:string,_value:string,id:string){const record=records.get(id);return record?{state:'found' as const,record}:{state:'missing' as const};},
  async createCertificateTXT(name:string,value:string,id:string,guard?:()=>Promise<void>){await guard!();assert(!records.has(id));creates++;const record={id:createHash('sha256').update(id).digest('hex').slice(0,32),name:'_acme-challenge.'+name,type:'TXT',content:value,ttl:60,proxied:false,version:'v1'};records.set(id,record);return {state:'accepted' as const,id:record.id};},
  async deleteCertificateTXT(_name:string,_value:string,id:string,before:unknown,guard?:()=>Promise<void>){await guard!();assert.deepEqual(records.get(id),before);records.delete(id);deletes++;return {state:'accepted' as const};},
 };
 return {issuer:new CertificateIssuer(env,fetcher),provider,counts:()=>({creates,deletes,signatures,recoveries}),certificate:(id:string)=>(issued.get(id) as {certificate:{fingerprint_sha256:string}})?.certificate};
}

import {PgCertificateTasks} from "../repositories/postgres/certificate-tasks.ts";
import {siteDNSConfig} from '../domain/site-dns.ts';
import {certificateTaskJoins,certificateTaskLive,certificateResourceAuthority} from '../repositories/certificate-task-access.ts';
import {machineDNSAccess} from '../repositories/machine-dns-access.ts';
import type {CertificateActor} from '../domain/certificate-workflow.ts';
import type {Bindings} from '../types.ts';
import {CircleRepository} from '../repositories/circle.ts';
import {workflowGuard} from '../repositories/certificate-workflow-guard.ts';
import {DNSConnectionsService} from './dns-connections.ts';
import {decodeDNSCredential,type DNSCredentialRow} from './dns-credential.ts';
import {AppError} from './errors.ts';
/** Internal exact-task credential access, never a public DNS permission. */
export async function certificateDNSGrant(env:Bindings,p:CertificateActor,id:string,revision:number){
 if(env.DATABASE_PROVIDER==='postgres') {
  const row=await new PgCertificateTasks(env).dnsCredential(p,id,revision);
  if(row.kind==='credential')return decodeDNSCredential(env,row);
  const config=siteDNSConfig(env);
  if(!config)throw new AppError('service_unavailable',503,'站点DNS授权未启用。');
  if(row.instance_id!==config.instance||row.zone_id!==config.zone_id||row.zone_name!==config.zone_name)throw new AppError('revision_conflict',409,'站点证书授权已变化。');
  return {token:env.SITE_DNS_TOKEN!,zone_id:row.zone_id,zone_name:row.zone_name,names:[row.name]};
 }
 const siteRepo=new CircleRepository(env.DB);
 const site=await siteRepo.statement("SELECT site_node_id FROM dns_connections WHERE id=? AND site_node_id IS NOT NULL",id).first();
 if(site) {
  const config=siteDNSConfig(env);
  if(!config)throw new AppError('service_unavailable',503,'站点DNS授权未启用。');
  const owner=p.kind==='certificate_workflow'?p.owner_id:p.id;
  const rows=await siteRepo.db.batch([
   ...(p.kind==='certificate_workflow'?workflowGuard(siteRepo,p,p.request_id):siteRepo.principalGuard(p)),
   siteRepo.statement(`SELECT sd.name,sd.zone_id,sd.zone_name,sd.instance_id ${certificateTaskJoins} JOIN site_node_dns sd ON sd.node_id=c.node_id AND sd.binding_id=d.id WHERE d.id=? AND d.revision=? AND c.connection_revision=d.revision AND c.owner_id=? AND d.site_node_id=c.node_id AND ${p.kind==='certificate_workflow' && p.cleanup_only?certificateResourceAuthority:certificateTaskLive} ${p.kind==='certificate_workflow'?'AND c.id=?':machineDNSAccess(p,true)}`,id,revision,owner,...(p.kind==='certificate_workflow'?[p.request_id]:p.kind==='key'?[p.hash]:[]))
  ]);
  const row=rows.at(-1)!.results[0] as {name:string;zone_id:string;zone_name:string;instance_id:string}|undefined;
  if(!row || row.instance_id!==config.instance || row.zone_id!==config.zone_id || row.zone_name!==config.zone_name)throw new AppError('revision_conflict',409,'站点证书授权已变化。');
  return {token:env.SITE_DNS_TOKEN!,zone_id:row.zone_id,zone_name:row.zone_name,names:[row.name]};
 }
 if(p.kind!=='certificate_workflow') return new DNSConnectionsService(env,p).providerGrant(id,revision);
 const repo=new CircleRepository(env.DB);
 const results=await repo.db.batch([...workflowGuard(repo,p,p.request_id),repo.statement(`SELECT d.id,d.owner_id,d.revision,d.token_sealed,d.zone_id,d.zone_name,d.names FROM certificate_tasks c JOIN dns_connections d ON d.id=c.connection_id WHERE c.id=? AND c.owner_id=? AND d.owner_id=c.owner_id AND d.id=? AND d.revision=? AND d.revision=c.connection_revision AND d.status='active'`,p.request_id,p.owner_id,id,revision)]);
 const row=results.at(-1)!.results[0] as DNSCredentialRow|undefined;
 if(!row) throw new AppError('revision_conflict',409,'证书DNS授权已变化。');
 return decodeDNSCredential(env,row);
}

import { siteDNSConfig, allocateSiteDNS, applySiteDNSName } from "../domain/site-dns.ts";
import {publicXHTTPSettings,retainXHTTPExtra,managedNodeSettingsSchema} from "@palsproxy/contracts";
import {usesManagedTLS} from "@palsproxy/contracts";
import { nodeArchiveImpactSchema, nodeListQuerySchema, nodeDetailSchema, nodeProvisionSchema, nodeProvisionUpdateSchema } from "@palsproxy/contracts";
import {PgNodeConfigs} from "../repositories/postgres/node-configs.ts";
import {PgAgentAudience} from "../repositories/postgres/agent-audience.ts";
import { ManagedSourceAudienceRepository } from "../repositories/managed-source-audience.ts";
import { nodeUpdateSchema, nodeUpdatedSchema, nodeArchiveSchema, nodesResponseSchema, nodeCreationSchema, privateNodeConfigSchema, z } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { NodeConfigRepository } from "../repositories/node-configs.ts";
import { AppError } from "./errors.ts";
import { allocateNodeMembers,privateNodeKeys } from "./node-credentials.ts";
import { idempotent, type PrepareReceipt } from "./idempotency.ts";
import { seal, unseal } from "../crypto/secrets.ts";

// Both sides have passed the same schema. Record keys (e.g. XHTTP headers)
// are unordered, but array order is significant for the transport.
function settingsKey(settings: z.infer<typeof managedNodeSettingsSchema>) {
  return JSON.stringify(settings, (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
      : value,
  );
}

// Public creation uses createIdempotent; create is the internal publication helper.
export class NodeConfigService {
  private env:Bindings;
  private principal:Principal;
  private repo:Pick<NodeConfigRepository,"list"|"publish"|"rename"|"archiveImpact"|"archive"|"receipt"|"readReceipt"|"cleanReceipts">;
  constructor(env:Bindings,principal:Principal) { this.env=env; this.principal=principal; this.repo=env.DATABASE_PROVIDER==="postgres"?new PgNodeConfigs(env,principal):new NodeConfigRepository(env.DB); }
  async provisionIdempotent(machineId:string,machineRevision:number,input:unknown,requestKey?:string) {
    const parsed=nodeProvisionSchema.safeParse(input);
    if(!parsed.success)throw new AppError('invalid_input',400,'节点输入无效。');
    return this.createIdempotent(machineId,machineRevision,{...parsed.data,member_ids:[this.principal.id]},requestKey,true);
  }
  async updateFromSharing(machineId:string,nodeId:string,machineRevision:number,input:unknown) {
    const parsed=nodeProvisionUpdateSchema.safeParse(input);
    if(!parsed.success)throw new AppError('invalid_input',400,'节点修改输入无效。');
    return this.updateConfig(machineId,nodeId,machineRevision,{...parsed.data,member_ids:[]},"edit");
  }
  async update(machineId:string,nodeId:string,machineRevision:number,input:unknown) {
    return this.updateConfig(machineId,nodeId,machineRevision,input,"explicit");
  }
  /** Internal sharing reconciliation. Requires machine write authorization; future
   * source/group mutation callers must orchestrate this before exposing downloads. */
  async reconcileMembers(machineId:string,nodeId:string,machineRevision:number) {
    const snapshot=await this.listForReconciliation(machineId,nodeId);
    return this.updateConfig(machineId,nodeId,machineRevision,{name:snapshot.row.name,settings:snapshot.config.settings,member_ids:[],node_revision:snapshot.row.revision},"reconcile");
  }
  private async listForReconciliation(machineId:string,nodeId:string) {
    if(!z.uuid().safeParse(machineId).success||!z.uuid().safeParse(nodeId).success)throw new AppError('invalid_input',400,'节点 ID 无效。');
    const snapshot=await this.repo.list(this.principal,machineId);
    const row=snapshot.nodes.find(n=>n.node_id===nodeId);
    if(!row)throw new AppError('not_found',404,'节点不存在。');
    return {row,config:await this.readConfig(machineId,row)};
  }
  private async updateConfig(machineId:string,nodeId:string,machineRevision:number,input:unknown,mode:"edit"|"explicit"|"reconcile") {
    const parsed=nodeUpdateSchema.safeParse(input);
    if(!parsed.success||!z.uuid().safeParse(machineId).success||!z.uuid().safeParse(nodeId).success||!Number.isSafeInteger(machineRevision)||machineRevision<1||machineRevision>=Number.MAX_SAFE_INTEGER)throw new AppError('invalid_input',400,'节点修改输入无效。');
    const data=parsed.data,snapshot=await this.repo.list(this.principal,machineId);
    const row=snapshot.nodes.find(n=>n.node_id===nodeId);
    if(!row)throw new AppError('not_found',404,'节点不存在。');
    if(snapshot.machine.revision!==machineRevision||row.revision!==data.node_revision)throw new AppError('revision_conflict',409,'节点或服务器版本已改变。');
    const previous=await this.readConfig(machineId,row);
    const siteDNSServer=row.site_dns && data.settings.server!==previous.settings.server ? data.settings.server : undefined;
    if(row.site_dns) data.settings=applySiteDNSName(data.settings,JSON.parse(row.site_dns).name);
    const retainedSettings=managedNodeSettingsSchema.safeParse(retainXHTTPExtra(data.settings,previous.settings));
    if(!retainedSettings.success)throw new AppError("invalid_input",400,"连接模式与已有高级参数不匹配，请重新上传或清除高级参数。");
    data.settings=retainedSettings.data;
    if(previous.settings.protocol!==data.settings.protocol)throw new AppError("invalid_input",400,"更换协议请新建节点。");
    // A display edit must not publish a configuration or detach the certificate
    // pinned to it. Sharing changes still reconcile independently at exchange.
    if (mode === "edit" && siteDNSServer === undefined &&
        settingsKey(data.settings) === settingsKey(previous.settings)) {
      await this.repo.rename(this.principal, machineId, nodeId, machineRevision, row.revision, data.name);
      return nodeUpdatedSchema.parse({
        node_id: nodeId, name: data.name, revision: row.revision,
        machine_revision: machineRevision + 1,
        ...publicXHTTPSettings(previous.settings),
        member_count: previous.members.length,
        pending_member_count: previous.pending_member_ids?.length ?? 0,
      });
    }
    const audienceDerived = mode !== "explicit";
    if(audienceDerived) data.member_ids=await (this.env.DATABASE_PROVIDER==="postgres"?new PgAgentAudience(this.env):new ManagedSourceAudienceRepository(this.env.DB)).desiredMembers(nodeId);
    const cipherChanged=previous.settings.protocol==="shadowsocks"&&data.settings.protocol==="shadowsocks"&&previous.settings.cipher!==data.settings.cipher;
 const retained=new Map((cipherChanged?[]:previous.members).map(m=>[m.member_id,m]));
    const nextRevision=row.revision+1;
    const config=privateNodeConfigSchema.parse({node_id:nodeId,machine_id:machineId,revision:nextRevision,...(row.site_dns && usesManagedTLS(data.settings) && (previous.await_site_certificate || this.env.SITE_DNS_CERTIFICATES_ENABLED==="true") ? {await_site_certificate:true} : {}),settings:data.settings,...await privateNodeKeys(data.settings,previous),...allocateNodeMembers(data.settings,data.member_ids,retained,this.principal.id)});
    const ciphertext=await seal(this.env.DATA_ENCRYPTION_KEY,JSON.stringify(config),`node:${nodeId}:${nextRevision}`);
    const result=await this.repo.publish(this.principal,{nodeId,machineId,machineRevision,previousRevision:row.revision,siteDNSServer,protocol:data.settings.protocol,tlsRequired:usesManagedTLS(data.settings),name:data.name,listen:data.settings.listen,port:data.settings.port,portEnd:"listen_port_end" in data.settings?data.settings.listen_port_end:undefined,cipher:data.settings.protocol==="shadowsocks"?data.settings.cipher:undefined,ciphertext,members:config.members.map(m=>m.member_id),desired_members:data.member_ids},audienceDerived);
    return nodeUpdatedSchema.parse({...result,name:data.name,...publicXHTTPSettings(data.settings),member_count:config.members.length,pending_member_count:config.pending_member_ids?.length??0});
  }
  private async readConfig(machineId:string,row:{node_id:string;revision:number;config_ciphertext:string;member_ids:string}) {
    try {
      const config=privateNodeConfigSchema.parse(JSON.parse(await unseal(this.env.DATA_ENCRYPTION_KEY,row.config_ciphertext,`node:${row.node_id}:${row.revision}`)));
      const grants=JSON.parse(row.member_ids) as string[];
      if(config.machine_id!==machineId||config.node_id!==row.node_id||config.revision!==row.revision||config.members.length!==grants.length||config.members.some(m=>!grants.includes(m.member_id)))throw new Error('mismatch');
      return config;
    } catch {throw new AppError('node_configuration_unavailable',409,'节点配置无法安全读取。');}
  }
  async archiveImpact(machineId:string,nodeId:string) {
    if(!z.uuid().safeParse(machineId).success||!z.uuid().safeParse(nodeId).success)throw new AppError('invalid_input',400,'节点 ID 无效。');
    return nodeArchiveImpactSchema.parse(await this.repo.archiveImpact(this.principal,machineId,nodeId));
  }
  async archive(machineId:string,nodeId:string,machineRevision:number,input:unknown) {
    const parsed=nodeArchiveSchema.safeParse(input);
    if(!parsed.success)throw new AppError('invalid_input',400,'节点归档输入无效。');
    return this.repo.archive(this.principal,machineId,nodeId,machineRevision,parsed.data.node_revision,parsed.data.retain_dns_records??false);
  }
  async list(machineId:string,query:unknown={}) {
    const filter=nodeListQuerySchema.safeParse(query);
    if(!filter.success)throw new AppError("invalid_input",400,"节点查询参数无效。");
    return this.readNodes(machineId,filter.data);
  }
  async get(machineId:string,nodeId:string) {
    if(!z.uuid().safeParse(nodeId).success)throw new AppError("invalid_input",400,"节点 ID 无效。");
    const result=await this.readNodes(machineId,{nodeId});
    if(!result.items[0])throw new AppError("not_found",404,"节点不存在或不可访问。");
    const {items,next_cursor,...metadata}=result;
    return nodeDetailSchema.parse({...metadata,node:items[0]});
  }
  private async readNodes(machineId:string,filter:{status?:"active"|"archived";cursor?:string;nodeId?:string}) {
    if(!z.uuid().safeParse(machineId).success)throw new AppError('invalid_input',400,'服务器 ID 无效。');
    const snapshot=await this.repo.list(this.principal,machineId,filter);
    try {
      const items=await Promise.all(snapshot.nodes.slice(0,100).map(async(row)=>{
        const config=await this.readConfig(machineId,row);
        const grants=config.members.map(m=>m.member_id);
        return {certificate_environment:this.env.CERTIFICATE_ISSUER_ENVIRONMENT??"staging",site_dns:row.site_dns?{...JSON.parse(row.site_dns),certificate_automation:this.env.SITE_DNS_CERTIFICATES_ENABLED==='true'}:null,node_id:row.node_id,paused:!!row.paused,archived_at:row.archived_at,name:row.name,revision:row.revision,...publicXHTTPSettings(config.settings),member_ids:grants,pending_member_count:config.pending_member_ids?.length??0,inactive_member_ids:JSON.parse(row.inactive_member_ids)};
      }));
      return nodesResponseSchema.parse({site_dns_template:siteDNSConfig(this.env)?.template??null,machine_id:machineId,machine_revision:snapshot.machine.revision,desired_revision:snapshot.machine.desired_revision,next_cursor:snapshot.nodes.length>100?items.at(-1)!.node_id:null,items});
    } catch {throw new AppError('node_configuration_unavailable',409,'节点配置无法安全读取。');}
  }
  async createIdempotent(machineId:string,machineRevision:number,input:unknown,requestKey?:string,sharingManaged=false) {
    const parsed=nodeCreationSchema.safeParse(input);
    if(!parsed.success||!z.uuid().safeParse(machineId).success||!Number.isSafeInteger(machineRevision)||machineRevision<1)
      throw new AppError('invalid_input',400,'节点输入无效。');
    const data={...parsed.data,member_ids:[...parsed.data.member_ids].sort()};
    return idempotent(this.env,this.repo,this.principal,'POST /machines/'+machineId+'/nodes',requestKey,{machineRevision,...data,sharingManaged},prepare=>this.create(machineId,machineRevision,data,prepare,sharingManaged));
  }
  async create(machineId:string,machineRevision:number,input:unknown,prepare?:PrepareReceipt,sharingManaged=false) {
    const parsed=nodeCreationSchema.safeParse(input);
    if(!parsed.success || !z.uuid().safeParse(machineId).success || !Number.isSafeInteger(machineRevision) || machineRevision<1)
      throw new AppError("invalid_input",400,"节点输入无效。");
    const nodeId=crypto.randomUUID(), data=parsed.data;
    const dnsConfig=siteDNSConfig(this.env);
    const siteDNS=dnsConfig ? allocateSiteDNS(dnsConfig,nodeId) : undefined;
    const siteDNSServer=data.settings.server;
    if(siteDNS) data.settings=applySiteDNSName(data.settings,siteDNS.name);
    const config=privateNodeConfigSchema.parse({node_id:nodeId,machine_id:machineId,revision:1,...(siteDNS && this.env.SITE_DNS_CERTIFICATES_ENABLED==="true" && usesManagedTLS(data.settings) ? {await_site_certificate:true} : {}),settings:data.settings,...await privateNodeKeys(data.settings),...allocateNodeMembers(data.settings,data.member_ids,new Map(),this.principal.id)});
    const ciphertext=await seal(this.env.DATA_ENCRYPTION_KEY,JSON.stringify(config),`node:${nodeId}:1`);
    const response={node_id:nodeId,revision:1,machine_revision:machineRevision+1,name:data.name,...publicXHTTPSettings(data.settings),member_count:config.members.length,pending_member_count:config.pending_member_ids?.length??0};
    if(prepare)await prepare(response,'node',nodeId);
    const result=await this.repo.publish(this.principal,{nodeId,machineId,machineRevision,previousRevision:0,siteDNS,siteDNSServer,protocol:data.settings.protocol,tlsRequired:usesManagedTLS(data.settings),name:data.name,listen:data.settings.listen,port:data.settings.port,portEnd:"listen_port_end" in data.settings?data.settings.listen_port_end:undefined,cipher:data.settings.protocol==="shadowsocks"?data.settings.cipher:undefined,ciphertext,members:config.members.map(m=>m.member_id),desired_members:data.member_ids},false,sharingManaged);
    return {...result,name:data.name,...publicXHTTPSettings(data.settings),member_count:config.members.length,pending_member_count:config.pending_member_ids?.length??0};
  }
}

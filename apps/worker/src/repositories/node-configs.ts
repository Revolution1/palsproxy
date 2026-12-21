import { siteDNSAddresses, siteDNSAllocationSchema } from "../domain/site-dns.ts";
import {DNSBindingsRepository} from "./dns-bindings.ts";
import { ManagedSourceAudienceRepository } from "./managed-source-audience.ts";
import { ManagedSourceLifecycleRepository } from "./managed-source-lifecycle.ts";
import ipaddr from "ipaddr.js";
import type { Receipt } from "../services/idempotency.ts";
import { z } from "@palsproxy/contracts";
import type { Principal } from "../services/principal.ts";
import { CircleRepository } from "./circle.ts";
import { AppError } from "../services/errors.ts";

export const publication = z.object({
 siteDNS:siteDNSAllocationSchema.optional(),
 siteDNSServer:z.string().max(253).optional(),
 tlsRequired:z.boolean().optional(),
 cipher:z.string().optional(),
 desired_members:z.array(z.uuid()).max(1000).optional(),
 protocol:z.enum(["trojan","shadowsocks","vmess","vless","http","socks","anytls","hysteria2","tuic","hysteria","mieru","naive"]).default("trojan"),
  nodeId: z.uuid(), machineId: z.uuid(),
  machineRevision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER - 1),
  previousRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1),
  portEnd:z.number().int().min(1).max(65535).optional(),
  listen:z.union([z.ipv4(),z.ipv6()]), port:z.number().int().min(1).max(65535),
  name: z.string().trim().min(1).max(80),
  ciphertext: z.string().max(1024 * 1024).regex(/^v1\.[a-f0-9]{24}\.[a-f0-9]{32,}$/),
  members: z.array(z.uuid()).max(1000),
}).strict().refine(input=>input.desired_members===undefined||(new Set(input.desired_members).size===input.desired_members.length&&input.members.every(id=>input.desired_members!.includes(id)))).refine(input => input.portEnd===undefined || ((input.protocol==="mieru"||(input.protocol==="shadowsocks"&&input.cipher==="2022-blake3-chacha20-poly1305")) && input.portEnd>=input.port && input.portEnd-input.port<64)).refine(input => (input.protocol==="vless" || input.protocol==="vmess" || input.protocol==="trojan") || ((input.protocol==="http"||input.protocol==="socks") ? input.tlsRequired!==undefined : input.tlsRequired===undefined||input.tlsRequired===(input.protocol!=="shadowsocks"&&input.protocol!=="mieru"))).refine((input) => new Set(input.members).size === input.members.length);

// Internal publication boundary. Caller must generate/encrypt the exact member
// configuration before this call. No public route accepts arbitrary ciphertext.
export class NodeConfigRepository extends CircleRepository {
  async rename(p: Principal, machineId: string, nodeId: string,
    machineRevision: number, nodeRevision: number, name: string) {
    const guard = crypto.randomUUID();
    await this.write(p, "node.renamed", nodeId, [
      this.statement(`INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(
        SELECT 1 FROM machines m JOIN node_instances n ON n.machine_id=m.id
        WHERE m.id=? AND m.owner_id=? AND m.revision=? AND m.enrollment_state='paired'
          AND m.deleted_at IS NULL AND n.id=? AND n.archived_at IS NULL
          AND (SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id)=?
      ) THEN 1 ELSE 0 END`, guard, machineId, p.id, machineRevision, nodeId, nodeRevision),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      this.statement("UPDATE node_instances SET name=? WHERE id=?", name, nodeId),
      // A create retry must not return the old display name at revision one.
      ...(nodeRevision === 1 ? [
        this.statement("UPDATE operation_receipts SET response_sealed=NULL WHERE resource_kind='node' AND resource_id=?", nodeId),
      ] : []),
      ...new ManagedSourceLifecycleRepository(this.db).changed(nodeId),
      this.statement("UPDATE machines SET revision=revision+1 WHERE id=?", machineId),
    ]);
  }
  async archiveImpact(p:Principal,machineId:string,nodeId:string,conflictOnMissing=false) {
    const affected = `SELECT member.id,member.display_name FROM members member WHERE member.status='active' AND member.id IN (
      SELECT g.member_id FROM node_version_members g WHERE g.node_id=n.id AND g.revision=(SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
      UNION SELECT sub.owner_id FROM subscriptions sub,json_each(sub.inputs) input
      JOIN source_managed_nodes binding ON binding.source_id=json_extract(input.value,'$.source_id') AND binding.node_id=n.id
      WHERE (json_extract(input.value,'$.selector.mode') IN ('all','rules') AND NOT EXISTS(SELECT 1 FROM json_each(input.value,'$.selector.excluded_node_ids') WHERE value=n.id))
        OR n.id IN (SELECT value FROM json_each(input.value,'$.selector.node_ids'))
    )`;
    const rows=await this.db.batch([...this.principalGuard(p),this.statement(`SELECT n.id AS node_id,m.revision AS machine_revision,(SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1) AS node_revision,n.archived_at,m.enrollment_state,(EXISTS(SELECT 1 FROM dns_operations WHERE node_id=n.id AND state NOT IN ('confirmed','cancelled')) OR EXISTS(SELECT 1 FROM site_node_dns WHERE node_id=n.id AND state IN ('pending','submitting','unconfirmed'))) AS dns_operation_pending,COALESCE((SELECT json_array_length(records) FROM node_domain_bindings WHERE node_id=n.id),0) AS retained_dns_records,
      (SELECT COUNT(*) FROM (${affected})) AS affected_member_count,
      (SELECT json_group_array(json_object('id',id,'display_name',display_name)) FROM (${affected} ORDER BY member.id LIMIT 50)) AS affected_members
       FROM node_instances n JOIN machines m ON m.id=n.machine_id WHERE m.id=? AND n.id=? AND m.owner_id=?`,machineId,nodeId,p.id,)]);
    const row=rows.at(-1)!.results[0] as {node_id:string;machine_revision:number;node_revision:number;archived_at:string|null;enrollment_state:string;dns_operation_pending:number;retained_dns_records:number;affected_member_count:number;affected_members:string}|undefined;
    if(!row)throw new AppError(conflictOnMissing?'revision_conflict':'not_found',conflictOnMissing?409:404,'节点不存在或不可访问。');
    return {node_id:row.node_id,node_revision:row.node_revision,machine_revision:row.machine_revision,can_archive:!row.archived_at&&!row.dns_operation_pending&&['paired','revoked'].includes(row.enrollment_state),dns_operation_pending:!!row.dns_operation_pending,retained_dns_records:row.retained_dns_records,affected_members:JSON.parse(row.affected_members) as {id:string;display_name:string}[],affected_member_count:row.affected_member_count};
  }
  async archive(p:Principal,machineId:string,nodeId:string,machineRevision:number,nodeRevision:number,retainDNSRecords=false) {
    if(!z.uuid().safeParse(machineId).success||!z.uuid().safeParse(nodeId).success||!Number.isSafeInteger(machineRevision)||machineRevision<1||machineRevision>=Number.MAX_SAFE_INTEGER||!Number.isSafeInteger(nodeRevision)||nodeRevision<1)throw new AppError('invalid_input',400,'节点归档输入无效。');
    const guard=crypto.randomUUID(),now=new Date().toISOString();
    const impact=await this.archiveImpact(p,machineId,nodeId,true);
    if(impact.dns_operation_pending)throw new AppError('node_dns_pending',409,'请先取消尚未提交的 DNS 操作或核对已提交结果，再归档节点。');
    if(impact.retained_dns_records && !retainDNSRecords)throw new AppError('dns_retention_confirmation_required',409,'归档将保留 DNS 记录，请明确确认。');
    await this.write(p,'node.archived',nodeId,[
      this.statement(`INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machines m JOIN node_instances n ON n.machine_id=m.id WHERE m.id=? AND m.owner_id=? AND m.revision=? AND m.desired_revision<9007199254740991 AND m.enrollment_state IN ('paired','revoked') AND n.id=? AND n.archived_at IS NULL AND (SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id)=?) THEN 1 ELSE 0 END`,guard,machineId,p.id,machineRevision,nodeId,nodeRevision,),
      this.statement('DELETE FROM auth_transaction_guards WHERE id=?',guard),
      this.statement("INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN NOT EXISTS(SELECT 1 FROM dns_operations WHERE node_id=? AND state NOT IN ('confirmed','cancelled')) AND NOT EXISTS(SELECT 1 FROM site_node_dns WHERE node_id=? AND state IN ('pending','submitting','unconfirmed')) AND (?=1 OR NOT EXISTS(SELECT 1 FROM node_domain_bindings WHERE node_id=?)) THEN 1 ELSE 0 END",guard,nodeId,nodeId,retainDNSRecords?1:0,nodeId),
      this.statement('DELETE FROM auth_transaction_guards WHERE id=?',guard),
      ...new DNSBindingsRepository(this.db).detachForArchive(nodeId),
      ...new ManagedSourceLifecycleRepository(this.db).changed(nodeId,true),
      this.statement('UPDATE node_instances SET archived_at=? WHERE id=?',now,nodeId),
      this.statement('DELETE FROM node_listeners WHERE node_id=?',nodeId),
      this.statement('UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=?',machineId),
    ]);
    return {ok:true as const};
  }
  async list(p:Principal,machineId:string,filter:{status?:"active"|"archived";cursor?:string;nodeId?:string}={}) {
    const guard=crypto.randomUUID();
    let result;
    try { result=await this.db.batch([
      ...this.principalGuard(p),
      this.statement(`INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machines m WHERE m.id=? AND m.owner_id=?) THEN 1 ELSE 0 END`,guard,machineId,p.id,),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?",guard),
      this.statement("SELECT id,revision,desired_revision FROM machines WHERE id=?",machineId),
      this.statement(`SELECT n.id AS node_id,n.name,n.paused,n.archived_at,v.revision,v.config_ciphertext,(SELECT json_object('name',d.name,'state',d.state) FROM site_node_dns d WHERE d.node_id=n.id) AS site_dns,
       (SELECT json_group_array(member_id) FROM node_version_members WHERE node_id=n.id AND revision=v.revision) AS member_ids,
       (SELECT json_group_array(g.member_id) FROM node_version_members g JOIN members u ON u.id=g.member_id WHERE g.node_id=n.id AND g.revision=v.revision AND u.status<>'active') AS inactive_member_ids
       FROM node_instances n LEFT JOIN node_config_versions v ON v.node_id=n.id AND v.sealed=1 AND v.revision=(SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
       WHERE n.machine_id=? AND ${filter.nodeId ? "n.id=?" : `n.archived_at IS ${filter.status === "archived" ? "NOT " : ""}NULL AND n.id>?`} ORDER BY n.id LIMIT 101`,machineId,filter.nodeId??filter.cursor??""),
    ]); } catch(error) {if(String(error).includes('CHECK constraint failed'))throw new AppError('not_found',404,'服务器不存在或不可访问。');throw error;}
    return {machine:result.at(-2)!.results[0] as {id:string;revision:number;desired_revision:number},nodes:result.at(-1)!.results as Array<{site_dns:string|null;node_id:string;archived_at:string|null;paused:number;name:string;revision:number;config_ciphertext:string;member_ids:string;inactive_member_ids:string}>};
  }
  override async readReceipt(p: Principal, id: string) {
    // Replay rechecks the current actor and machine ownership.
    // A later configuration or archival invalidates this creation response.
    let results;
    try {
      results=await this.db.batch([
        ...this.principalGuard(p),
        this.statement(`SELECT r.*,CASE WHEN r.resource_kind='node' THEN EXISTS(SELECT 1 FROM node_instances n JOIN machines m ON m.id=n.machine_id WHERE n.id=r.resource_id AND m.owner_id=? AND m.enrollment_state='paired' AND n.archived_at IS NULL AND (SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id)=1 AND EXISTS(SELECT 1 FROM node_config_versions WHERE node_id=n.id AND revision=1 AND sealed=1) AND NOT EXISTS(SELECT 1 FROM node_version_members v JOIN members u ON u.id=v.member_id WHERE v.node_id=n.id AND v.revision=1 AND u.status<>'active')) ELSE 0 END AS available FROM operation_receipts r WHERE r.id=?`,p.id,id),
      ]);
    } catch(error) {
      if(String(error).includes('CHECK constraint failed'))throw new AppError('revision_conflict',409,'权限已改变。');
      throw error;
    }
    return (results.at(-1)!.results[0] as (Receipt & {available:number})|undefined)??null;
  }
  async publish(p: Principal, input: z.input<typeof publication>, audienceDerived = false, sharingManaged = false) {
    const parsed = publication.safeParse(input);
    if (!parsed.success) throw new AppError("invalid_input", 400, "节点配置无效。");
    const data = parsed.data;
    const guard = crypto.randomUUID(), now = new Date().toISOString();
    const members = JSON.stringify(data.members);
 const desiredMembers=JSON.stringify(data.desired_members??data.members);
    const address=ipaddr.process(data.listen).toString(),wildcard=address==='0.0.0.0'||address==='::'?1:0;
    const statements = [
      this.statement("INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machines WHERE id=? AND owner_id=? AND revision=? AND enrollment_state='paired' AND desired_revision<9007199254740991) THEN 1 ELSE 0 END",guard,data.machineId,p.id,data.machineRevision),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?",guard),
    ];

    statements.push(
      this.statement("INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN (SELECT COUNT(*) FROM node_instances WHERE machine_id=? AND archived_at IS NULL AND id<>?)<100 AND NOT EXISTS(SELECT 1 FROM node_instances n LEFT JOIN node_listeners l ON l.node_id=n.id WHERE n.machine_id=? AND n.archived_at IS NULL AND n.id<>? AND (l.node_id IS NULL OR (l.port<=? AND COALESCE(l.port_end,l.port)>=? AND (l.address=? OR l.wildcard=1 OR ?=1)))) THEN 1 ELSE 0 END",guard,data.machineId,data.nodeId,data.machineId,data.nodeId,data.portEnd??data.port,data.port,address,wildcard),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?",guard),
    );
    if(audienceDerived) statements.push(...new ManagedSourceAudienceRepository(this.db).audienceGuard(data.nodeId,data.desired_members??data.members));
    if (data.previousRevision === 0) statements.push(this.statement("INSERT INTO node_instances(id,machine_id,name,protocol,created_at) VALUES(?,?,?,?,?)",data.nodeId,data.machineId,data.name,data.protocol,now));
    if (data.previousRevision === 0 && data.siteDNS) {
      const dns = data.siteDNS;
      if (!dns.name.endsWith(dns.template.slice(1)) || !/^[a-f0-9]{20}$/.test(dns.name.slice(0, -dns.template.slice(1).length)))
        throw new AppError("invalid_input",400,"域名分配无效。");
      statements.push(this.statement("INSERT INTO site_node_dns(node_id,binding_id,instance_id,zone_id,zone_name,name,created_at,creator_kind,creator_key_hash) VALUES(?,?,?,?,?,?,?,?,?)",data.nodeId,dns.binding,dns.instance,dns.zone_id,dns.zone_name,dns.name,now,p.kind,p.kind==='key'?p.hash:null));
      statements.push(this.statement("INSERT INTO dns_connections(id,owner_id,name,provider,zone_id,zone_name,names,revision,status,token_sealed,created_at,updated_at,site_node_id) VALUES(?,?,?,'cloudflare',?,?,?,1,'active','site-authority',unixepoch(),unixepoch(),?)",dns.binding,p.id,"Site node authority",dns.zone_id,dns.zone_name,JSON.stringify([dns.name]),data.nodeId));
      const addresses=siteDNSAddresses(data.siteDNSServer??"");
      if(addresses.ipv4.length || addresses.ipv6.length) statements.push(this.statement("INSERT INTO node_dns_expectations(node_id,revision,node_revision,ipv4,ipv6) VALUES(?,2,1,?,?)",data.nodeId,JSON.stringify(addresses.ipv4),JSON.stringify(addresses.ipv6)),this.statement("UPDATE site_node_dns SET state='pending' WHERE node_id=?",data.nodeId));
    }
    if(data.previousRevision>0 && data.siteDNSServer!==undefined) {
      const addresses=siteDNSAddresses(data.siteDNSServer);
      if(!addresses.ipv4.length && !addresses.ipv6.length)throw new AppError("invalid_input",400,"自动域名的地址更新需要明确公网 IP。");
      statements.push(this.statement("UPDATE site_node_dns SET operation_kind=CASE WHEN state='configured' THEN 'update' ELSE 'create' END,operation_id=CASE WHEN state='configured' THEN ? ELSE NULL END,state='pending',intent='null',desired_ipv4=?,desired_ipv6=?,revision=revision+1 WHERE node_id=? AND (state='configured' OR (state IN ('waiting_address','pending') AND operation_kind='create'))",crypto.randomUUID(),JSON.stringify(addresses.ipv4),JSON.stringify(addresses.ipv6),data.nodeId),...this.guard());
      statements.push(this.statement("INSERT INTO node_dns_expectations(node_id,revision,node_revision,ipv4,ipv6) VALUES(?,2,?,?,?) ON CONFLICT(node_id) DO UPDATE SET revision=node_dns_expectations.revision+1,node_revision=excluded.node_revision,ipv4=excluded.ipv4,ipv6=excluded.ipv6",data.nodeId,data.previousRevision+1,JSON.stringify(addresses.ipv4),JSON.stringify(addresses.ipv6)));
    }
    // A config-only edit does not invalidate the owner's explicit IP before first DNS submission.
    if(data.previousRevision>0 && data.siteDNSServer===undefined) statements.push(this.statement("UPDATE node_dns_expectations SET node_revision=?,revision=revision+1 WHERE node_id=? AND node_revision=? AND EXISTS(SELECT 1 FROM site_node_dns WHERE node_id=? AND operation_kind='create' AND state IN ('waiting_address','pending'))",data.previousRevision+1,data.nodeId,data.previousRevision,data.nodeId));
    statements.push(
      this.statement("INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM node_instances n WHERE n.id=? AND n.machine_id=? AND n.archived_at IS NULL AND COALESCE((SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id),0)=?) AND NOT EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN members m ON m.id=j.value WHERE m.id IS NULL OR m.status<>'active') THEN 1 ELSE 0 END",guard,data.nodeId,data.machineId,data.previousRevision,desiredMembers),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?",guard),
      this.statement("INSERT INTO node_config_versions(node_id,machine_id,revision,config_ciphertext,created_at) VALUES(?,?,?,?,?)",data.nodeId,data.machineId,data.previousRevision+1,data.ciphertext,now),
      this.statement("INSERT INTO node_version_members(node_id,revision,member_id) SELECT ?,?,value FROM json_each(?)",data.nodeId,data.previousRevision+1,members),
      this.statement("UPDATE node_config_versions SET sealed=1 WHERE node_id=? AND revision=?",data.nodeId,data.previousRevision+1),
      this.statement("UPDATE node_instances SET name=?,protocol=? WHERE id=?",data.name,data.protocol,data.nodeId),
      this.statement("INSERT INTO node_connection_metadata(node_id,tls_required) VALUES(?,?) ON CONFLICT(node_id) DO UPDATE SET tls_required=excluded.tls_required",data.nodeId,(data.tlsRequired??(data.protocol!=="shadowsocks"&&data.protocol!=="mieru"))?1:0),
      this.statement("INSERT INTO node_listeners(node_id,machine_id,address,port,wildcard,port_end) VALUES(?,?,?,?,?,?) ON CONFLICT(node_id) DO UPDATE SET address=excluded.address,port=excluded.port,wildcard=excluded.wildcard,port_end=excluded.port_end",data.nodeId,data.machineId,address,data.port,wildcard,data.portEnd??data.port),
      this.statement("UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=?",data.machineId),
    );
    const sources=new ManagedSourceLifecycleRepository(this.db);
    if(data.previousRevision===0) statements.push(...sources.bind(data.machineId,data.nodeId,p));
    statements.push(...sources.changed(data.nodeId));
    if(audienceDerived || sharingManaged) statements.push(this.statement("UPDATE node_instances SET sharing_managed=1 WHERE id=?",data.nodeId));
    await this.write(p,"node.configuration_published",data.nodeId,statements);
    return {node_id:data.nodeId,revision:data.previousRevision+1,machine_revision:data.machineRevision+1};
  }
}

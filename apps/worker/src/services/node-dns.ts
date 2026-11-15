import {PgNodeDNS} from "../repositories/postgres/node-dns.ts";
import {authStore} from "../repositories/identity.ts";
import { NodeDNSRepository } from "../repositories/node-dns.ts";
import { nodeDNSCheckSchema, z } from "@palsproxy/contracts";
import ipaddr from "ipaddr.js";
import { DNSResolver } from "../adapters/dns.ts";
import { NodeConfigService } from "./node-configs.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { AppError } from "./errors.ts";
import { digest } from "./setup.ts";
export class NodeDNSService {
  readonly nodes: NodeConfigService;
  readonly repo: Pick<NodeDNSRepository,"read"|"save"|"limit">;
  readonly principal: Principal;
  readonly resolver: Pick<DNSResolver, "resolve">;
  constructor(
    env: Bindings,
    p: Principal,
    resolver: Pick<DNSResolver, "resolve"> = new DNSResolver(),
  ) {
    this.nodes = new NodeConfigService(env, p);
    if(env.DATABASE_PROVIDER==="postgres") {const dns=new PgNodeDNS(env,p),auth=authStore(env);this.repo={read:dns.observation.bind(dns),save:dns.saveObservation.bind(dns),limit:auth.limit.bind(auth)};} else this.repo = new NodeDNSRepository(env.DB);
    this.principal = p;
    this.resolver = resolver;
  }
  async observation(machineId: string, nodeId: string) {
    if (
      !z.uuid().safeParse(machineId).success ||
      !z.uuid().safeParse(nodeId).success
    )
      throw new AppError("invalid_input", 400, "节点 ID 无效。");
    return this.repo.read(this.principal, machineId, nodeId);
  }
  async check(machineId: string, nodeId: string) {
    const startedAt = new Date().toISOString();
    if (!z.uuid().safeParse(nodeId).success)
      throw new AppError("invalid_input", 400, "节点 ID 无效。");
    const before = await this.nodes.list(machineId),
      node = before.items.find((n) => n.node_id === nodeId);
    if (!node) throw new AppError("not_found", 404, "节点不存在或不可访问。");
    await this.repo.limit(
      await digest("dns-check:" + this.principal.id),
      Math.floor(Date.now() / 1000),
      60,
      12,
    );
    const host = node.settings.server,
      literal = ipaddr.isValid(host) ? ipaddr.parse(host).toString() : null;
    const results = literal ? [] : await this.resolver.resolve(host);
    const after = await this.nodes.list(machineId),
      current = after.items.find((n) => n.node_id === nodeId);
    if (
      !current ||
      current.revision !== node.revision ||
      current.settings.server !== host
    )
      throw new AppError(
        "revision_conflict",
        409,
        "检查期间节点配置已变化，请重新检查。",
      );
    const result = nodeDNSCheckSchema.parse({
      machine_id: machineId,
      node_id: nodeId,
      node_revision: node.revision,
      host,
      checked_at: new Date().toISOString(),
      resolver: "cloudflare-doh",
      mode: literal ? "literal" : "dns",
      literal_ip: literal,
      results,
    });
    await this.repo.save(this.principal, result, startedAt);
    return result;
  }
}

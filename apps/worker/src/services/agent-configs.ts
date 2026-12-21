import {refreshPeriods} from "../repositories/subscription-period.ts";
import { agentConfigStores } from "../repositories/agent-config-store.ts";
import { nodeDesiredMemberIds, serverXHTTPExtra } from "@palsproxy/contracts";
import {
  privateNodeConfigSchema,
  shadowsocksKeySize,
  usesManagedTLS,
  agentConfigurationSchema,
  type z,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { type StoredNodeConfig } from "../repositories/agent-configs.ts";
import { type AudienceChange } from "../repositories/agent-audience.ts";
import { seal, unseal } from "../crypto/secrets.ts";
import { digest } from "./setup.ts";
import { readAccess, type NodeAccess } from "../repositories/subscription-access.ts";
import { projectAccess } from "./subscription-access.ts";
import { allocateNodeMembers } from "./node-credentials.ts";
import { AppError } from "./errors.ts";

// Match Fleet.Apply after projecting subscription accounts. A control-plane
// member alone is not an account that can start a QUIC or named listener.
function deferredReason(
  node: z.infer<typeof privateNodeConfigSchema>,
): "certificate" | "access" | null {
  if (node.await_site_certificate && !node.issued_certificate)
    return "certificate";
  if (node.members.length) return null;
  const settings = node.settings;
  switch (settings.protocol) {
    case "vless":
    case "vmess":
    case "trojan":
      return null;
    case "shadowsocks":
      return shadowsocksKeySize(settings.cipher) ? "access" : null;
    default:
      return "access";
  }
}

// Machine-secret response. Never attach this to member-facing metadata routes.
export class AgentConfigService {
  private env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  private async decode(machineId: string, row: StoredNodeConfig) {
    try {
      const config = privateNodeConfigSchema.parse(
        JSON.parse(
          await unseal(
            this.env.DATA_ENCRYPTION_KEY,
            row.config_ciphertext,
            `node:${row.node_id}:${row.revision}`,
          ),
        ),
      );
      const grants = JSON.parse(row.member_ids) as string[];
      if (
        config.machine_id !== machineId ||
        config.node_id !== row.node_id ||
        config.revision !== row.revision ||
        config.members.length !== grants.length ||
        config.members.some((m) => !grants.includes(m.member_id))
      )
        throw new Error("mismatch");
      return config;
    } catch {
      throw new AppError(
        "node_configuration_unavailable",
        409,
        "节点配置无法安全读取。",
      );
    }
  }
  async read(authorization: string | undefined) {
    return this.load(authorization, "control");
  }
  // Only exchange calls this after shared telemetry admission. Authorization
  // and final audience checks remain identical to the public configuration API.
  async readForExchange(authorization: string | undefined, admitted?: { hash: string; machine_id: string }) {
    return this.load(authorization, "exchange", admitted);
  }
  private async load(authorization: string | undefined, mode: "control" | "exchange", admitted?: { hash: string; machine_id: string }) {
    if (!authorization || !/^Bearer pm_[a-f0-9]{64}$/.test(authorization))
      throw new AppError("authentication_required", 401, "需要有效机器凭证。");
    const { repo, audience, publication } = agentConfigStores(this.env);
    const hash = await digest(authorization.slice(7));
    const identity = admitted?.hash === hash ? admitted : await repo.machineIdentity(hash);
    if (!identity)
      throw new AppError("authentication_required", 401, "机器凭证已失效。");
    if (mode === "control")
      await repo.limit(
        await digest("machine-configuration:" + identity.machine_id),
        Math.floor(Date.now() / 1000),
        60,
        12,
      );
    await refreshPeriods(this.env);
    let snapshot = await repo.snapshot(hash);
    if (
      snapshot.id !== identity.machine_id ||
      snapshot.nodes.length > 100 ||
      snapshot.nodes.some((n) => n.inactive_members > 0 && !n.sharing_managed)
    )
      throw new AppError(
        "node_configuration_unavailable",
        409,
        "节点授权需要更新。",
      );
    const changes: AudienceChange[] = [];
    const shared = snapshot.nodes.filter(row => row.sharing_managed);
    const audiences = await audience.desiredForNodes(shared.map(row => row.node_id));
    // Key by the exact snapshot row. A publication reload must decode the fresh rows.
    const decoded = new Map<StoredNodeConfig, z.infer<typeof privateNodeConfigSchema>>();
    for (const [index, row] of shared.entries()) {
      const config = await this.decode(snapshot.id, row);
      decoded.set(row, config);
      const desired = audiences[index];
      if (
        JSON.stringify(nodeDesiredMemberIds(config)) === JSON.stringify(desired)
      )
        continue;
      const retained = new Map(config.members.map((m) => [m.member_id, m]));
      const {
        issued_certificate: _binding,
        pending_member_ids: _pending,
        ...base
      } = config;
      const next = privateNodeConfigSchema.parse({
        ...base,
        revision: row.revision + 1,
        ...allocateNodeMembers(config.settings, desired, retained),
      });
      changes.push({
        node_id: row.node_id,
        revision: row.revision,
        members: next.members.map((m) => m.member_id),
        desired_members: desired,
        ciphertext: await seal(
          this.env.DATA_ENCRYPTION_KEY,
          JSON.stringify(next),
          `node:${row.node_id}:${next.revision}`,
        ),
      });
    }
    if (changes.length) {
      await publication.apply(hash, snapshot.id, snapshot.revision, changes);
      decoded.clear();
      snapshot = await repo.snapshot(hash);
    }
    if (
      snapshot.id !== identity.machine_id ||
      snapshot.nodes.length > 100 ||
      snapshot.nodes.some((n) => n.inactive_members > 0)
    )
      throw new AppError(
        "node_configuration_unavailable",
        409,
        "节点授权需要更新。",
      );
    const nodes = await Promise.all(
      snapshot.nodes.map(async (row) => {
        const original = decoded.get(row) ?? await this.decode(snapshot.id, row);
        if (!original.issued_certificate && !row.issued_certificate) return original;
        const { issued_certificate: _storedBinding, ...config } = original;
        return privateNodeConfigSchema.parse({
          ...config,
          ...(row.issued_certificate
            ? { issued_certificate: JSON.parse(row.issued_certificate) }
            : {}),
        });
      }),
    );
    const grants = snapshot.nodes.some(n => n.sharing_managed)
      ? await readAccess(this.env, {machineHash:hash}) : [];
    if (grants.some(g=>g.desired_revision!==snapshot.desired_revision))
      throw new AppError("revision_conflict",409,"节点访问已改变，请重试。");
    const byNode = new Map<string, NodeAccess[]>();
    for (const grant of grants) {
      const entries = byNode.get(grant.node_id);
      if (entries) entries.push(grant);
      else byNode.set(grant.node_id, [grant]);
    }
    const wire = await Promise.all(nodes.map(async (node,index)=>{
      if (!snapshot.nodes[index].sharing_managed) return node;
      return projectAccess(this.env, node, byNode.get(node.node_id) ?? []);
    }));
    const metadata = wire.map((node) => {
      const deferred = deferredReason(node);
      return {
        node_id: node.node_id,
        revision: node.revision,
        tls_required: usesManagedTLS(node.settings),
        deferred,
        deferred_revision: deferred ? snapshot.desired_revision : null,
      };
    });
    await publication.assertCurrent(
      hash,
      snapshot.id,
      snapshot.revision,
      nodes
        .filter((_, index) => snapshot.nodes[index].sharing_managed)
        .map((n) => ({
          node_id: n.node_id,
          members: nodeDesiredMemberIds(n),
        })),
      metadata,
      snapshot.desired_revision,
    );
    const boundaries=[...new Set(grants.flatMap(g=>g.boundary?[g.boundary]:[]))].sort((a,b)=>a-b);
    const response = agentConfigurationSchema.safeParse({
      ...(grants[0]?.meter_revision?{meter_revision:grants[0].meter_revision}:{}),
      ...(boundaries.length?{meter_boundaries:boundaries}:{}),
      machine_id: snapshot.id,
      revision: snapshot.desired_revision,
      // CSR preparation needs the full catalog. Exchange and presence must
      // agree on exactly which listeners will run at this revision.
      nodes: wire
        .filter((_, i) => mode === "control" || !metadata[i].deferred)
        .map(({ pending_member_ids: _pending, await_site_certificate: _waiting, ...node }) => node),
    });
    if (!response.success)
      throw new AppError(
        "node_configuration_unavailable",
        409,
        "节点配置无法安全读取。",
      );
    // Disabled obfuscation must retain the wire shape accepted by older Agents.
    for (const node of response.data.nodes) {
      if (
        node.settings.protocol === "vless" ||
        node.settings.protocol === "vmess" ||
        node.settings.protocol === "trojan"
      ) {
        const extra = serverXHTTPExtra(node.settings.xhttp_extra);
        if (extra) node.settings.xhttp_extra = extra;
        else delete node.settings.xhttp_extra;
      }
      if (
        (node.settings.protocol === "vless" ||
          node.settings.protocol === "vmess" ||
          node.settings.protocol === "trojan") &&
        node.settings.security === "tls"
      )
        delete node.settings.security;
      if (
        node.settings.protocol === "hysteria" ||
        node.settings.protocol === "hysteria2"
      ) {
        if (!node.settings.obfs_enabled) delete node.settings.obfs_enabled;
        // Public ports are externally forwarded to the single runtime listener.
        delete node.settings.ports;
        delete node.settings.hop_interval;
      }
    }
    return response.data;
  }
}

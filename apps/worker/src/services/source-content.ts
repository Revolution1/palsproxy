import { addEntryRegions, type EntryRegions } from "../geoip/index.ts";
import { safeSnapshot } from "../repositories/source-catalog.ts";
import type { UpstreamUsage } from "@palsproxy/contracts";
import { validateVlessClientKeys } from "../crypto/vless-encryption.ts";
import { usageBudgetStore } from "../repositories/usage-budgets.ts";
import {
  sourceUpstreamHeadersSchema,
  type SourceRenameRule,
  type SourceUpstreamHeaders,
  type Source,
  type SourceImportFormat,
  type ManualNode,
} from "@palsproxy/contracts";
import {
  parseSubscription,
  SubscriptionParseError,
} from "@palsproxy/subscriptions/import";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import type { SourceActor } from "./source-actor.ts";
import { SourceFetcher } from "../adapters/source-fetch.ts";
import { sourceStore, type SourceStore } from "../repositories/source-store.ts";
import { SourceReader } from "./source-reader.ts";
import { seal, unseal } from "../crypto/secrets.ts";
import { AppError } from "./errors.ts";
export const headerNames = (headers?: SourceUpstreamHeaders) =>
  (["Accept", "Authorization", "User-Agent"] as const).filter(
    (name) => headers?.[name] !== undefined,
  );

export type StoredNode = ManualNode & { id: string };

// Rename rules and the per-address cache stay out of the shared projection.
export type SnapshotContent = { nodes: StoredNode[]; rules: SourceRenameRule[]; geoip?: EntryRegions };
export function snapshotContent(plaintext: string): SnapshotContent {
  const data = JSON.parse(plaintext);
  return Array.isArray(data) ? { nodes: data, rules: [] } : data;
}

// Shared content processing keeps node identities and encrypted storage consistent
// across source editing and synchronization entry points.
export class SourceContentService<
  P extends SourceActor = Principal,
> extends SourceReader {
  repo: SourceStore;
  readonly env: Bindings;
  readonly p: P;
  readonly fetcher: SourceFetcher;
  constructor(env: Bindings, p: P, fetcher = new SourceFetcher(env)) {
    const store = sourceStore(env, p);
    super(env, p, store);
    this.fetcher = fetcher;
    this.env = env;
    this.p = p;
    this.repo = store;
  }
  async owned(id: string) {
    const row = await this.get(id);
    if (row.owner_id !== this.p.id)
      throw new AppError("forbidden", 403, "只有来源所有者可修改。");
    return row;
  }
  async snapshot(
    sourceId: string,
    nodes: ManualNode[],
    previous: SnapshotContent = { nodes: [], rules: [] },
    metadata?: (Pick<ReturnType<typeof parseSubscription>, "upstreamGroups" | "upstreamRoutes" | "upstreamPolicies"> & { originalNames?: string[] }) | Pick<Source, "nodes" | "upstream_policies" | "snapshot_id">,
    rules: SourceRenameRule[] = [],
  ) {
    for (const node of nodes) await validateVlessClientKeys(node);
    const id = crypto.randomUUID();
    // Identity ignores the display name, but includes every connection parameter.
    const identity = ({ name: _name, id: _id, ...connection }: StoredNode) =>
      JSON.stringify(connection);
    const previousByConnection = new Map<string, StoredNode[]>();
    for (const node of previous.nodes) {
      const key = identity(node);
      const matches = previousByConnection.get(key) ?? [];
      matches.push(node);
      previousByConnection.set(key, matches);
    }
    // Imports supply fresh metadata by name. Manual edits retain hints only for stable IDs.
    const prior = metadata && "snapshot_id" in metadata ? metadata : undefined;
    const upstream = metadata && !("snapshot_id" in metadata) ? metadata : undefined;
    const previousById = new Map(prior?.nodes.map(node => [node.id, node]));
    const incoming = new Map<string, Set<string>>();
    const entries = [];
    for (const node of nodes) {
      const fingerprint = identity({ ...node, id: "" });
      const names = incoming.get(fingerprint) ?? new Set<string>();
      // Keep imported aliases editable without allowing new manual duplicates.
      if (!upstream && names.size && (
        names.has(node.name) || names.size >= (previousByConnection.get(fingerprint)?.length ?? 0)
      ))
        throw new AppError("duplicate_node", 400, "同一来源不能包含重复连接。");
      if (names.has(node.name)) {
        if (upstream?.originalNames) throw new AppError("duplicate_node", 400, "同一连接的别名重复。");
        continue;
      }
      names.add(node.name);
      incoming.set(fingerprint, names);
      entries.push({ node, fingerprint });
    }
    const stored = entries.map(({ node, fingerprint }) => {
      const candidates = previousByConnection.get(fingerprint) ?? [];
      const named = candidates.find(old => old.name === node.name);
      // A rename is unambiguous only for a connection with a single entry on both sides.
      const renamed = candidates.length === 1 && incoming.get(fingerprint)?.size === 1
        ? candidates[0] : undefined;
      return { ...node, id: named?.id ?? renamed?.id ?? crypto.randomUUID() };
    });
    // Re-index by stable IDs for manual edits. A fresh import always replaces the graph.
    const positions = new Map(stored.map((n, i) => [n.id, i]));
    const current = new Map(entries.map(({node}, i) => [node, i]));
    const indices = prior ? prior.nodes.map(n => positions.get(n.id)) : nodes.map(n => current.get(n));
    const policies = (prior?.upstream_policies ?? upstream?.upstreamPolicies)?.map(group => ({
      ...group,
      members: group.members.flatMap<string | number>(m => {
        if (typeof m === "string") return [m];
        const i = indices[m];
        return i === undefined ? [] : [i];
      }),
    }));
    const rows = stored.map(({ id, name, protocol }, index) => {
      const original = upstream?.originalNames?.[index] ?? name;
      const old = previousById.get(id);
      const groups = upstream?.upstreamGroups?.get(original) ?? old?.upstream_groups;
      const routes = upstream?.upstreamRoutes?.get(original) ?? old?.upstream_routes;
      return {
        id, name, protocol,
        ...(groups?.length ? { upstream_groups: groups } : {}),
        ...(routes?.length ? { upstream_routes: routes } : {}),
      };
    });
    const geoip = await addEntryRegions(rows, stored, previous);
    return {
      id,
      sealed_nodes: await seal(
        this.env.DATA_ENCRYPTION_KEY,
        JSON.stringify(rules.length || geoip ? { nodes: stored, rules, geoip } : stored),
        JSON.stringify(["source", sourceId, id]),
      ),
      safe_nodes: safeSnapshot(rows, policies),
    };
  }
  async readHeaders(id: string, sealed: string | null) {
    if (sealed === null) return {} as SourceUpstreamHeaders;
    try {
      return sourceUpstreamHeadersSchema.parse(
        JSON.parse(
          await unseal(
            this.env.DATA_ENCRYPTION_KEY,
            sealed,
            JSON.stringify(["source-headers", id]),
          ),
        ),
      );
    } catch {
      throw new AppError("storage_unavailable", 503, "来源配置不可用。");
    }
  }
  sealHeaders(id: string, headers: SourceUpstreamHeaders) {
    return seal(
      this.env.DATA_ENCRYPTION_KEY,
      JSON.stringify(headers),
      JSON.stringify(["source-headers", id]),
    );
  }
  async importURL(
    url: string,
    inputFormat: SourceImportFormat = "auto",
    headers?: SourceUpstreamHeaders,
  ) {
    await usageBudgetStore(this.env).admit("fetches");
    let usage: UpstreamUsage | null = null;
    const text = await this.fetcher.fetch(url, headers, (value) => { usage = value; }, inputFormat);
    if (/^\s*(?:<!doctype html|<html)/i.test(text) && /(?:sorry, you have been blocked|cf-error-details|access denied|访问受限|仅限中国大陆)/i.test(text.slice(0,8192)))
      throw new AppError("source_access_page",503,"上游返回了访问限制页面。");
    return { ...this.importText(text, inputFormat), usage };
  }
  importText(text: string, inputFormat: SourceImportFormat = "auto") {
    try {
      return parseSubscription(text, inputFormat);
    } catch (error) {
      if (error instanceof SubscriptionParseError)
        throw new AppError(
          error.code,
          400,
          "订阅内容无法导入，请检查格式和支持的协议。",
        );
      throw error;
    }
  }
}

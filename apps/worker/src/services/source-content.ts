import { validateVlessClientKeys } from "../crypto/vless-encryption.ts";
import { usageBudgetStore } from "../repositories/usage-budgets.ts";
import {
  sourceUpstreamHeadersSchema,
  type SourceUpstreamHeaders,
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
    previous: StoredNode[] = [],
  ) {
    for (const node of nodes) await validateVlessClientKeys(node);
    const id = crypto.randomUUID();
    // Identity ignores the display name, but includes every connection parameter.
    const identity = ({ name: _name, id: _id, ...connection }: StoredNode) =>
      JSON.stringify(connection);
    const unique = new Set<string>();
    const stored = nodes.map((node) => {
      const fingerprint = identity({ ...node, id: "" });
      if (unique.has(fingerprint))
        throw new AppError("duplicate_node", 400, "同一来源不能包含重复连接。");
      unique.add(fingerprint);
      return {
        ...node,
        id:
          previous.find((n) => identity(n) === fingerprint)?.id ??
          crypto.randomUUID(),
      };
    });
    return {
      id,
      sealed_nodes: await seal(
        this.env.DATA_ENCRYPTION_KEY,
        JSON.stringify(stored),
        JSON.stringify(["source", sourceId, id]),
      ),
      safe_nodes: JSON.stringify(
        stored.map(({ id, name, protocol }) => ({ id, name, protocol })),
      ),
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
    const text = await this.fetcher.fetch(url, headers);
    try {
      return parseSubscription(text, inputFormat);
    } catch (error) {
      if (error instanceof SubscriptionParseError)
        throw new AppError(
          error.code,
          400,
          "上游订阅无法导入，请检查格式和支持的协议。",
        );
      throw error;
    }
  }
}

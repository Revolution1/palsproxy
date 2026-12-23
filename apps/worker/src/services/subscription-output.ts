import { activeRoutingRules } from "./routing-rules.ts";
import { importedNodeLimit,type Source } from "@palsproxy/contracts";
import { UpstreamIndex } from "@palsproxy/subscriptions/upstream";
import type { SubscriptionInput } from "@palsproxy/contracts";
import { readBatchSize } from "../repositories/postgres/batch-reads.ts";
import { PgSourceReader } from "../repositories/postgres/source-reader.ts";
import { PgManagedSources } from "../repositories/postgres/managed-sources.ts";
import { managedSourceStore } from "../repositories/managed-source-store.ts";
import type { DeliveryAuthorization } from "../repositories/delivery-authorization.ts";

import { matchesNodeSelector, sourceRegion } from "@palsproxy/subscriptions/selection";
import type { RecipeCompiler } from "./recipe-compiler.ts";
import { compileTemplate } from "@palsproxy/subscriptions/template";
import {
  type SourcePurposeDeclaration,
  builtinRecipe, regionHint,
  filteredBuiltinRecipe,
  recipeNodeRef,
  prepareRecipe,
} from "@palsproxy/subscriptions/recipe";
import { snapshotContent } from "./source-content.ts";
import { ManagedSourceReader } from "./managed-source-reader.ts";
import type { ManagedGuard } from "../repositories/managed-sources.ts";
import { isNodeListTarget, z, manualNodeSchema } from "@palsproxy/contracts";
import type { RenderNode } from "@palsproxy/subscriptions/render";
import type { IncompatibleNodes, SubscriptionTarget } from "@palsproxy/contracts";
import { incompatibleNodeOption, renderSubscription, supportsNodeProtocol } from "@palsproxy/subscriptions/output";
import type { Bindings } from "../types.ts";
import type { ReadPrincipal } from "./principal.ts";
import { SourceReader } from "./source-reader.ts";
import { DistributionAdmission } from "./distribution-admission.ts";
import { unseal } from "../crypto/secrets.ts";
import { AppError } from "./errors.ts";
import { sourceDeliveryStore } from "../repositories/source-delivery-store.ts";
import { nowSeconds } from "./auth.ts";
export { outputInputsSchema, type OutputInputs } from "@palsproxy/contracts";
import { outputInputsSchema, type OutputInputs } from "@palsproxy/contracts";
export function subscriptionFormatCompatibility(
  inputs: OutputInputs,
  nodes: readonly RenderNode[],
  target: SubscriptionTarget,
) {
  const kept: RenderNode[] = [];
  const incompatible: IncompatibleNodes = [];
  for (const item of nodes) {
    const protocolSupported = supportsNodeProtocol(target, item.node.protocol);
    const option = isNodeListTarget(target) && item.blocked_hostnames?.length
      ? "route-restrictions" : protocolSupported ? incompatibleNodeOption(target, item.node) : undefined;
    if (protocolSupported && !option) kept.push(item);
    else incompatible.push({
      node_id: item.node_id, source_id: item.source_id,
      name: item.node.name, protocol: item.node.protocol,
      ...(option ? { unsupported_option: option } : {}),
    });
  }
  const retained = new Set(kept.map((item) => item.source_id));
  const skipped = new Set(incompatible.map((item) => item.source_id).filter((id) => !retained.has(id)));
  let failure: AppError | undefined;
  if (inputs.some((input) => input.required && skipped.has(input.source_id)))
    failure = new AppError("subscription_required_source", 409, "必选来源没有此输出格式可用的节点。");
  else if (!kept.length)
    failure = new AppError("subscription_empty", 409, "此输出格式没有可用节点。");
  return { nodes: kept, incompatible, skipped, failure };
}

export function compatibleSubscriptionNodes(inputs: OutputInputs, nodes: readonly RenderNode[], target: SubscriptionTarget) {
  const compatibility = subscriptionFormatCompatibility(inputs, nodes, target);
  if (compatibility.failure) throw compatibility.failure;
  return compatibility;
}

export class SubscriptionOutput {
  readonly env: Bindings;
  readonly sources: SourceReader;
  private admissionInstance?: DistributionAdmission;
  get admission() {
    return (this.admissionInstance ??= new DistributionAdmission(this.env));
  }
  readonly p: ReadPrincipal;
  constructor(env: Bindings, p: ReadPrincipal) {
    this.env = env;
    this.p = p;
    this.sources = new SourceReader(env, p);
  }
  // Bound encrypted snapshot memory and preserve input order and optional-source errors.
  private async *sourceInputs(inputs: OutputInputs, accessMode?: "member_catalog") {
    const repo = this.sources.repo;
    if (!this.env.PG_IDENTITY_RPC || !(repo instanceof PgSourceReader) || inputs.length === 1) {
      for (const input of inputs) yield {
        input, source: await this.sources.available(input.source_id, accessMode),
        snapshot: undefined, managedSnapshot: undefined,
      };
      return;
    }
    const managed = new PgManagedSources(this.env);
    for (let i = 0; i < inputs.length; i += readBatchSize) {
      const page = inputs.slice(i, i + readBatchSize);
      const rows = await this.sources.availableMany(page.map(input => input.source_id), accessMode);
      const sources = rows.filter((s): s is Source => !!s);
      const snapshots = await repo.snapshots(sources.filter(s => s.kind !== "managed"), accessMode);
      const managedSnapshots = await managed.snapshots(this.p,
        sources.filter(s => s.kind === "managed").map(s => s.id), accessMode);
      for (const [index, input] of page.entries()) yield {
        input, source: rows[index],
        snapshot: snapshots.get(input.source_id),
        managedSnapshot: managedSnapshots.get(input.source_id),
      };
    }
  }
  /** Internal only: future HTTP callers must separately authorize subscription/secret delivery. */
  async prepare(raw: OutputInputs, { requireAllFixed = false } = {}) {
    const member = this.p.kind === "key" || this.p.kind === "session" ? this.p : undefined;
    const accessMode = member ? "member_catalog" : undefined;
    const parsed = outputInputsSchema.safeParse(raw);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "订阅来源选择无效。");
    const managed: ManagedGuard[] = [];
    const catalog=new Map<string,Source>();
    const candidates: { id: string; revision: number }[] = [],
      nodes: RenderNode[] = [];
    const purposeSources: (SourcePurposeDeclaration & { revision: number })[] = [];
    const omitted: { source_id: string; reason: string }[] = [];
    const unavailable = (input: OutputInputs[number], reason: string) => {
      if (input.required)
        throw new AppError(
          "subscription_required_source",
          409,
          "必选来源当前不可用。",
        );
      omitted.push({ source_id: input.source_id, reason });
    };
    const managedReader = new ManagedSourceReader(this.env, this.p);
    for await (const { input, source, snapshot: prefetched, managedSnapshot } of this.sourceInputs(parsed.data, accessMode)) {
      if (!source) {
        unavailable(input, "source_unavailable");
        continue;
      }
      catalog.set(source.id,source);
      if (source.purposes?.length)
        purposeSources.push({ id: source.id, revision: source.revision, purposes: source.purposes });
      const facts = new Map(source.nodes.map((node) => [node.id, node]));
      if (source.kind === "managed") {
        try {
          const matches = (n: RenderNode) =>
            matchesNodeSelector(input.selector, {
              id: n.node_id,
              ...n.node,
              metadata: facts.get(n.node_id)?.metadata,
              observed_region: n.region ?? undefined,
            });
          const prepared = await managedReader.prepare(source.id, accessMode,
            input.selector.mode === "fixed" ? undefined : { sourceRevision: source.revision, matches },
            managedSnapshot,
          );
          if (prepared.guard.source_revision !== source.revision)
            throw new AppError(
              "revision_conflict",
              409,
              "来源标注或配置已改变，请重试。",
            );
          const selected = prepared.nodes.filter(matches);
          if (
            requireAllFixed && input.selector.mode === "fixed" &&
            selected.length !== input.selector.node_ids.length
          ) {
            unavailable(input, "selected_node_unavailable");
            continue;
          }
          if (!selected.length) {
            unavailable(input, "source_unavailable");
            continue;
          }
          nodes.push(
            ...selected.map((node) => {
              const metadata = facts.get(node.node_id)?.metadata;
              return {
                ...node,
                ...(source.purposes?.length ? { source_purposes: source.purposes } : {}),
                ...(metadata?.region ? { region: metadata.region, region_source: "declared" as const } : {}),
                tags: metadata?.tags,
                blocked_hostnames: metadata?.blocked_hostnames,
                ...(input.source_alias
                  ? { source_alias: input.source_alias }
                  : {}),
              };
            }),
          );
          managed.push({
            ...prepared.guard,
            nodes: prepared.guard.nodes.filter((n) =>
              selected.some((s) => s.node_id === n.node_id),
            ),
          });
          candidates.push({
            id: source.id,
            revision: prepared.guard.source_revision,
          });
        } catch (error) {
          if (
            error instanceof AppError &&
            [
              "not_found",
              "subscription_empty",
              "node_configuration_unavailable",
            ].includes(error.code)
          ) {
            unavailable(input, "source_unavailable");
            continue;
          }
          throw error;
        }
        continue;
      }
      const snapshot = prefetched ? prefetched() : await this.sources.repo.snapshot(
        source.snapshot_id,
        source.id,
        member,
      );
      if (!snapshot) {
        if (member) throw new AppError("revision_conflict", 409, "来源已改变，请重试。");
        throw new AppError("storage_unavailable", 503, "来源快照不可用。");
      }
      let stored;
      try {
        const plaintext = await unseal(
          this.env.DATA_ENCRYPTION_KEY,
          snapshot.sealed_nodes,
          JSON.stringify(["source", source.id, snapshot.id]),
        );
        // Strip only the stored ID before strict connection validation.
        const { nodes: data } = snapshotContent(plaintext);
        if (!Array.isArray(data) || data.length < 1 || data.length > importedNodeLimit)
          throw new Error("shape");
        stored = data.map(({ id, ...connection }) => ({
          id: z.uuid().parse(id),
          node: manualNodeSchema.parse(connection),
        }));
        if (new Set(stored.map((n) => n.id)).size !== stored.length)
          throw new Error("duplicate");
      } catch {
        throw new AppError(
          "encrypted_data_unavailable",
          503,
          "来源快照无法读取。",
        );
      }
      const upstream = source.upstream_policies?.length ? new UpstreamIndex(source) : undefined;
      const selected = stored.filter((n) =>
        matchesNodeSelector(input.selector, {
          ...facts.get(n.id),
          id: n.id,
          name: n.node.name,
          protocol: n.node.protocol,
        }),
      );
      if (
        requireAllFixed && input.selector.mode === "fixed" &&
        selected.length !== input.selector.node_ids.length
      ) {
        unavailable(input, "selected_node_unavailable");
        continue;
      }
      if (!selected.length) {
        unavailable(input, "selection_empty");
        continue;
      }
      nodes.push(
        ...selected.map((n) => {
          const info = facts.get(n.id);
          return {
            source_id: source.id,
            ...(input.source_alias ? { source_alias: input.source_alias } : {}),
            ...(source.purposes?.length ? { source_purposes: source.purposes } : {}),
            ...(upstream ? { upstream } : {}),
            upstream_groups: info?.upstream_groups,
            upstream_routes: info?.upstream_routes,
            ...(info ? sourceRegion(info) : {}),
            tags: info?.metadata?.tags,
            blocked_hostnames: info?.metadata?.blocked_hostnames,
            node_id: n.id,
            node: n.node,
          };
        }),
      );
      candidates.push({ id: source.id, revision: source.revision });
    }
    if (!nodes.length)
      throw new AppError("subscription_empty", 409, "当前没有可用节点。");
    // Apply per-subscription names before scripts/templates, without mutating source snapshots.
    const aliases = new Map(
      parsed.data.map((input) => [input.source_id, input.output_aliases]),
    );
    const namedNodes = nodes.map((item) => {
      const hint = regionHint(item);
      item = { ...item, ...hint, region: hint.region ?? null };
      const name = aliases.get(item.source_id)?.[item.node_id];
      const source = catalog.get(item.source_id);
      if (source?.kind === "managed" && source.record.billing_direction === "both") {
        const label = (name ?? item.node.name).slice(0, 75).replace(/[\uD800-\uDBFF]$/, "");
        return { ...item, node: { ...item.node, name: label + " [2x]" } };
      }
      return name === undefined
        ? item
        : { ...item, node: { ...item.node, name } };
    });
    // Validate complete candidates before recording issues; never return this unfiltered result.
    const ruleBook = await activeRoutingRules(this.env);
    prepareRecipe(namedNodes, builtinRecipe(namedNodes, namedNodes, undefined, purposeSources, undefined, undefined, ruleBook.sets));
    const selectedSources = new Set(candidates.map(({ id }) => id));
    const checkedSources = candidates.concat(purposeSources
      .filter(({ id }) => !selectedSources.has(id))
      .map(({ id, revision }) => ({ id, revision })));
    return {
      catalog, ruleBook,
      inputs: parsed.data,
      candidates,
      checkedSources,
      purposeSources,
      nodes: namedNodes,
      omitted,
      managed,
    };
  }
  async generate(
    raw: OutputInputs,
    ip: string | undefined,
    recordDistribution = false,
    template?: unknown,
    compiler?: RecipeCompiler,
    authorization?: DeliveryAuthorization,
    target: SubscriptionTarget = "clash-meta",
    routing?: SubscriptionInput["routing"],
    onDelivered?:(sources:Source[])=>void,
  ) {
    if (this.p.kind === "subscription_generation")
      throw new AppError("forbidden", 403, "自动检查不能分发节点。");
    let { ruleBook, catalog,inputs, candidates, nodes, omitted, managed, checkedSources, purposeSources } =
      await this.prepare(raw);
    const originalNodes = nodes;
    const unavailable = (input: OutputInputs[number], reason: string) => {
      if (input.required)
        throw new AppError(
          "subscription_required_source",
          409,
          "必选来源当前不可用。",
        );
      omitted.push({ source_id: input.source_id, reason });
    };
    const compatibility = compatibleSubscriptionNodes(inputs, nodes, target);
    if (compatibility.incompatible.length) {
      nodes = compatibility.nodes;
      candidates = candidates.filter((candidate) => !compatibility.skipped.has(candidate.id));
      const kept = new Set(nodes.map(recipeNodeRef));
      managed = managed.filter((guard) => !compatibility.skipped.has(guard.source_id)).map((guard) => ({
        ...guard,
        nodes: guard.nodes.filter((node) => kept.has(recipeNodeRef({ source_id: guard.source_id, node_id: node.node_id }))),
      }));
      for (const source_id of compatibility.skipped) unavailable(
        inputs.find((input) => input.source_id === source_id)!,
        "incompatible_protocol",
      );
    }
    const compile =
      compiler?.compile ??
      (template === undefined
        ? undefined
        : async (input: readonly RenderNode[]) =>
            compileTemplate(input, template, undefined, undefined, undefined, ruleBook.sets));
    const compileInput = nodes;
    const initial = await compile?.(nodes, ruleBook.sets);
    if (initial) {
      const refs = new Set(initial.plan.nodes.map((n) => n.ref));
      nodes = nodes.filter((n) => refs.has(recipeNodeRef(n)));
      const used = new Set(nodes.map((n) => n.source_id));
      candidates = candidates.filter((c) => used.has(c.id));
      managed = managed
        .filter((g) => used.has(g.source_id))
        .map((g) => ({
          ...g,
          nodes: g.nodes.filter((n) =>
            nodes.some(
              (item) =>
                item.node_id === n.node_id && item.source_id === g.source_id,
            ),
          ),
        }));
    }
    // Resolve DNS group IDs against this subscription before allocating slots.
    // Only deterministic plans on exactly the same input can reuse this render.
    const output = { dns: routing?.dns, appendNodeId: routing?.append_node_id };
    const preview = renderSubscription(
      target,
      nodes,
      initial?.plan ?? filteredBuiltinRecipe(nodes, originalNodes, purposeSources, target, routing, ruleBook.sets),
      initial?.settings,
      output,
    );
    const managedIds = new Set(managed.map((g) => g.source_id));
    const external = candidates.filter((c) => !managedIds.has(c.id));
    const admitted = external.length
      ? await this.admission.reserve(this.p, external, ip)
      : {
          accepted_ids: [] as string[],
          omitted: [] as { source_id: string; reason: string }[],
          guard: { revision: 0, groups: [] },
        };
    const checks = this.env.PG_IDENTITY_RPC && managed.length > 1
      ? await new PgManagedSources(this.env).current(this.p, managed)
      : undefined;
    for (const [index, guard] of managed.entries()) {
      try {
        if (checks) checks[index]();
        else await managedSourceStore(this.env).assertCurrent(this.p, guard);
        admitted.accepted_ids.push(guard.source_id);
      } catch (error) {
        if (
          error instanceof AppError &&
          error.code === "managed_source_changed"
        )
          unavailable(
            inputs.find((i) => i.source_id === guard.source_id)!,
            "source_unavailable",
          );
        else throw error;
      }
    }
    for (const item of admitted.omitted) {
      unavailable(
        inputs.find((s) => s.source_id === item.source_id)!,
        item.reason,
      );
    }
    const allowed = new Set(admitted.accepted_ids),
      filtered = nodes.filter((n) => allowed.has(n.source_id));
    if (!filtered.length)
      throw new AppError("subscription_empty", 409, "当前没有可用节点。");
    const unchanged = filtered.length === compileInput.length &&
      filtered.every((node, index) => node === compileInput[index]);
    const reuse = unchanged && (!compiler || compiler.deterministic);
    const compiled = reuse ? initial : await compile?.(filtered, ruleBook.sets);
    const outputNodes = compiled
      ? prepareRecipe(filtered, compiled.plan).nodes
      : filtered;
    const usedSources = new Set(outputNodes.map((node) => node.source_id));
    const text = reuse ? preview : renderSubscription(
      target,
      filtered,
      compiled?.plan ?? filteredBuiltinRecipe(filtered, originalNodes, purposeSources, target, routing, ruleBook.sets),
      compiled?.settings,
      output,
    );
    const metadataIds = new Set(originalNodes
      .filter((node) => (node.upstream_routes?.length || node.source_purposes?.length) && !usedSources.has(node.source_id))
      .map((node) => node.source_id));
    if (!compile) {
      // The default plan also consumes declarations from sources with no selected node.
      for (const source of purposeSources) {
        if (!usedSources.has(source.id)) metadataIds.add(source.id);
      }
    }
    const routeMetadataSources = checkedSources.filter((source) => metadataIds.has(source.id));
    if (recordDistribution)
      await sourceDeliveryStore(this.env).recordDistribution(
        this.p,
        candidates.filter((c) => usedSources.has(c.id)),
        admitted.guard,
        nowSeconds(),
        managed.filter((g) => usedSources.has(g.source_id)),
        authorization,
        routeMetadataSources,
      );
    onDelivered?.([...usedSources].map(id=>catalog.get(id)!));
    return {
      text,
      target,
      source_ids: admitted.accepted_ids.filter((id) => usedSources.has(id)),
      node_count: outputNodes.length,
      omitted,
    };
  }
}

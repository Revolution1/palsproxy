import { managedSourceStore } from "../repositories/managed-source-store.ts";
import type { DeliveryAuthorization } from "../repositories/delivery-authorization.ts";

import { matchesNodeSelector } from "@palsproxy/subscriptions/selection";
import type { RecipeCompiler } from "./recipe-compiler.ts";
import { compileTemplate } from "@palsproxy/subscriptions/template";
import {
  builtinRecipe,
  recipeNodeRef,
  prepareRecipe,
} from "@palsproxy/subscriptions/recipe";
import { ManagedSourceReader } from "./managed-source-reader.ts";
import type { ManagedGuard } from "../repositories/managed-sources.ts";
import { z, manualNodeSchema } from "@palsproxy/contracts";
import type { RenderNode } from "@palsproxy/subscriptions/render";
import type { SubscriptionTarget } from "@palsproxy/contracts";
import { renderSubscription } from "@palsproxy/subscriptions/output";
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
  /** Internal only: future HTTP callers must separately authorize subscription/secret delivery. */
  async prepare(raw: OutputInputs) {
    const parsed = outputInputsSchema.safeParse(raw);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "订阅来源选择无效。");
    const managed: ManagedGuard[] = [];
    const candidates: { id: string; revision: number }[] = [],
      nodes: RenderNode[] = [];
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
    for (const input of parsed.data) {
      let source;
      try {
        source = await this.sources.get(input.source_id);
      } catch (error) {
        if (error instanceof AppError && error.code === "not_found") {
          unavailable(input, "source_unavailable");
          continue;
        }
        throw error;
      }
      if (source.status !== "active" || source.distribution_paused) {
        unavailable(input, "source_unavailable");
        continue;
      }
      if (source.kind === "managed") {
        try {
          const prepared = await new ManagedSourceReader(
            this.env,
            this.p,
          ).prepare(source.id);
          if (prepared.guard.source_revision !== source.revision)
            throw new AppError(
              "revision_conflict",
              409,
              "来源标注或配置已改变，请重试。",
            );
          const selected = prepared.nodes.filter((n) =>
            matchesNodeSelector(input.selector, {
              id: n.node_id,
              ...n.node,
              metadata: source.nodes.find((node) => node.id === n.node_id)
                ?.metadata,
            }),
          );
          if (
            input.selector.mode === "fixed" &&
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
            ...selected.map((node) => ({
              ...node,
              ...(input.source_alias
                ? { source_alias: input.source_alias }
                : {}),
            })),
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
      const snapshot = await this.sources.repo.snapshot(
        source.snapshot_id,
        source.id,
      );
      if (!snapshot)
        throw new AppError("storage_unavailable", 503, "来源快照不可用。");
      let stored;
      try {
        const plaintext = await unseal(
          this.env.DATA_ENCRYPTION_KEY,
          snapshot.sealed_nodes,
          JSON.stringify(["source", source.id, snapshot.id]),
        );
        // Strip only the stored ID before strict connection validation.
        const data = JSON.parse(plaintext);
        if (!Array.isArray(data) || data.length < 1 || data.length > 100)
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
      const selected = stored.filter((n) =>
        matchesNodeSelector(input.selector, {
          id: n.id,
          ...n.node,
          metadata: source.nodes.find((node) => node.id === n.id)?.metadata,
        }),
      );
      if (
        input.selector.mode === "fixed" &&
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
        ...selected.map((n) => ({
          source_id: source.id,
          ...(input.source_alias ? { source_alias: input.source_alias } : {}),
          node_id: n.id,
          node: n.node,
        })),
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
      const name = aliases.get(item.source_id)?.[item.node_id];
      return name === undefined
        ? item
        : { ...item, node: { ...item.node, name } };
    });
    // Validate complete candidates before recording issues; never return this unfiltered result.
    prepareRecipe(namedNodes, builtinRecipe(namedNodes));
    return {
      inputs: parsed.data,
      candidates,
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
  ) {
    if (this.p.kind === "subscription_generation")
      throw new AppError("forbidden", 403, "自动检查不能分发节点。");
    let { inputs, candidates, nodes, omitted, managed } =
      await this.prepare(raw);
    const unavailable = (input: OutputInputs[number], reason: string) => {
      if (input.required)
        throw new AppError(
          "subscription_required_source",
          409,
          "必选来源当前不可用。",
        );
      omitted.push({ source_id: input.source_id, reason });
    };
    const compile =
      compiler ??
      (template === undefined
        ? undefined
        : async (input: readonly RenderNode[]) =>
            compileTemplate(input, template));
    if (compile) {
      const { plan } = await compile(nodes),
        refs = new Set(plan.nodes.map((n) => n.ref));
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
    // Reject target-incompatible selected connections before allocating distribution slots.
    renderSubscription(target, nodes);
    const managedIds = new Set(managed.map((g) => g.source_id));
    const external = candidates.filter((c) => !managedIds.has(c.id));
    const admitted = external.length
      ? await this.admission.reserve(this.p, external, ip)
      : {
          accepted_ids: [] as string[],
          omitted: [] as { source_id: string; reason: string }[],
          guard: { revision: 0, groups: [] },
        };
    for (const guard of managed) {
      try {
        await managedSourceStore(this.env).assertCurrent(
          this.p,
          guard,
        );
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
    const compiled = compile ? await compile(filtered) : undefined;
    const outputNodes = compiled
      ? prepareRecipe(filtered, compiled.plan).nodes
      : filtered;
    const usedSources = new Set(outputNodes.map((node) => node.source_id));
    const text = renderSubscription(
      target,
      filtered,
      compiled?.plan,
      compiled?.settings,
    );
    if (recordDistribution)
      await sourceDeliveryStore(this.env).recordDistribution(
        this.p,
        candidates.filter((c) => usedSources.has(c.id)),
        admitted.guard,
        nowSeconds(),
        managed.filter((g) => usedSources.has(g.source_id)),
        authorization,
      );
    return {
      text,
      target,
      source_ids: admitted.accepted_ids.filter((id) => usedSources.has(id)),
      node_count: outputNodes.length,
      omitted,
    };
  }
}

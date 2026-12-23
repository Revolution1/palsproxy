import { clientCompatibilityError } from "./subscription-errors.ts";
import { recordSubscriptionFailure } from "./subscription-failures.ts";
import { secretDigest } from "../crypto/secrets.ts";
import { RecipeService } from "./recipes.ts";
import { compileStoredRecipe } from "./recipe-compiler.ts";
import { renderSubscription } from "@palsproxy/subscriptions/output";
import { filteredBuiltinRecipe, prepareRecipe, RecipeError } from "@palsproxy/subscriptions/recipe";
import { RenderError } from "@palsproxy/subscriptions/render";
import {
  subscriptionInputSchema,
  subscriptionDefaultTargetSchema,
  validationIssues,
  type SubscriptionInput,
  type SubscriptionListFilters,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { type SubscriptionRow } from "../repositories/subscriptions.ts";
import {
  subscriptionStore,
  type SubscriptionStore,
} from "../repositories/subscription-store.ts";
import { compatibleSubscriptionNodes, SubscriptionOutput } from "./subscription-output.ts";
import { type Principal } from "./principal.ts";
import { subscriptionLinksStore } from "../repositories/subscription-links-store.ts";
import type { SubscriptionChecks } from "../repositories/subscription-checks.ts";

import type { PrepareReceipt } from "./idempotency.ts";
import { idempotent } from "./idempotency.ts";
import {
  createSubscriptionToken,
  readSubscriptionToken,
} from "./subscription-credentials.ts";
import { AppError } from "./errors.ts";

import { outputNodeSnapshot } from "./subscription-output-history.ts";
import { readHistoricalOutput } from "./subscription-history-snapshot.ts";
import { sealSubscriptionHistory } from "./subscription-history-snapshot.ts";
import { subscriptionBinding, readRouting } from "./subscription-binding.ts";

import {adjust,configure,quotaView,policy} from "../domain/subscription-quota.ts";
import {refreshPeriods} from "../repositories/subscription-period.ts";
const view = (row: SubscriptionRow) => ({
  ...quotaView(row),
  id: row.id,
  name: row.name,
  record: row.record ? JSON.parse(row.record) : null,
  inputs: JSON.parse(row.inputs),
  routing: readRouting(row),
  source_count: JSON.parse(row.inputs).length,
  base_node_count: row.base_node_count ?? null,
  base_generated_at: row.base_generated_at ?? null,
  link_count: row.link_count ?? 1,
  default_link_status: row.default_link_status ?? "active",
  default_link_requires_reset: row.sealed_token === "",
  target: row.target,
  template: subscriptionBinding(row, "template"),
  script: subscriptionBinding(row, "script"),
  status: row.status,
  revision: row.revision,
  created_at: row.created_at,
  updated_at: row.updated_at,
});
import { managedUsage } from "./subscription-access.ts";
export class SubscriptionService {
  readonly repo: SubscriptionStore;
  readonly output: SubscriptionOutput;
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
    this.repo = subscriptionStore(env, p);
    this.output = new SubscriptionOutput(env, p);
  }
  async owned(id: string) {
    const [row] = await this.repo.readOwned(this.p, "", id);
    if (!row) throw new AppError("not_found", 404, "订阅不存在。");
    const due=policy(row).due;
    if(due!==null&&due<=Date.now()/1000){
      await refreshPeriods(this.env,id);
      const [fresh]=await this.repo.readOwned(this.p,"",id);
      if(!fresh)throw new AppError("not_found",404,"订阅不存在。");
      return fresh;
    }
    return row;
  }
  async get(id: string) {
    return view(await this.owned(id));
  }
  async detail(id:string) {
    const sub=await this.get(id);
    const managed_usage=await managedUsage(this.env,this.p,id);
    return {...sub,...(managed_usage.length?{managed_usage}:{})};
  }
  async list(cursor: string, filters: SubscriptionListFilters = {}) {
    let { rows, total } = await this.repo.listFiltered(
      this.p,
      cursor,
      filters,
    );
    if(rows.some(row=>{const due=policy(row).due;return due!==null&&due<=Date.now()/1000;})){
      await refreshPeriods(this.env);
      ({rows,total}=await this.repo.listFiltered(this.p,cursor,filters));
    }
    return {
      items: rows.slice(0, 50).map((raw) => {
        const { inputs, ...summary } = view(raw);
        // Avoid sending entire rule lists when a picker needs only subscription summaries.
        const source_ids = inputs.map((input: { source_id: string }) => input.source_id);
        if (!summary.routing?.custom) return { ...summary, source_ids };
        const { custom, ...routing } = summary.routing;
        return { ...summary, routing, has_custom_routing: true, source_ids };
      }),
      next_cursor: rows.length > 50 ? rows[49].id : null,
      total,
    };
  }
  async validate(raw: SubscriptionInput) {
    const result = subscriptionInputSchema.safeParse(raw);
    if (!result.success)
      throw new AppError("invalid_input", 400, "订阅配置无效。");
    const prepared = await this.output.prepare(result.data.inputs, { requireAllFixed: true });
    // At save time every selected source/node must be accessible; optionality applies to later delivery.
    if (prepared.omitted.length)
      throw new AppError(
        "subscription_inputs_unavailable",
        409,
        "选中的来源或节点已不可用。",
      );
    if(result.data.quota && result.data.quota.mode!=="unlimited" &&
       (!prepared.managed.length||prepared.managed.length!==result.data.inputs.length))
      throw new AppError("quota_ineligible",409,"只有全部使用自建节点的订阅可以设限。");
    const checks: SubscriptionChecks = {
      sources: prepared.checkedSources,
      managed: prepared.managed,
      recipes: [],
    };
    const binding = result.data.template ?? result.data.script;
    const primary = binding
      ? await new RecipeService(this.env, this.p).read(binding.recipe_id, binding.version)
      : undefined;
    if (primary && primary.kind !== (result.data.script ? "script" : "template"))
      throw new AppError("invalid_recipe_template", 400, "所选方案类型与内容不符。");
    if (binding) checks.recipes.push({ recipe_id: binding.recipe_id, version: binding.version });
    const targets = result.data.target ? [result.data.target] : subscriptionDefaultTargetSchema.options;
    let validated: { target: (typeof targets)[number]; nodes: typeof prepared.nodes; processing: unknown } | undefined;
    let firstFailure: unknown;
    for (const target of targets) {
      try {
        const { nodes } = compatibleSubscriptionNodes(
          result.data.inputs,
          prepared.nodes,
          target,
        );
        const compiled = primary || result.data.routing?.custom
          ? await compileStoredRecipe(
              this.env,
              primary?.bundle.payload,
              nodes,
              undefined,
              binding?.params,
              undefined,
              { sets: prepared.ruleBook.sets, custom: result.data.routing?.custom, target, inputs: prepared.inputs },
            )
          : undefined;
        renderSubscription(target, nodes, compiled?.plan ?? filteredBuiltinRecipe(nodes, prepared.nodes, prepared.purposeSources, target, result.data.routing, prepared.ruleBook.sets), compiled?.settings, { dns: result.data.routing?.dns, appendNodeId: result.data.routing?.append_node_id });
        validated = {
          target,
          nodes: compiled ? prepareRecipe(nodes, compiled.plan).nodes : nodes,
          processing: compiled ?? null,
        };
        break;
      } catch (error) {
        const unavailable = error instanceof AppError &&
          (error.code === "subscription_required_source" || error.code === "subscription_empty");
        if (!(error instanceof RenderError || error instanceof RecipeError || unavailable)) throw error;
        firstFailure ??= error;
      }
    }
    if (!validated) {
      const compatibility = clientCompatibilityError(firstFailure);
      if (compatibility) throw compatibility;
      if (firstFailure instanceof AppError) throw firstFailure;
      if (primary || result.data.routing?.custom)
        throw new AppError(
          "invalid_recipe_template",
          400,
          "模板或节点引用无效。",
          false,
          firstFailure instanceof RecipeError && firstFailure.path.length
            ? validationIssues([firstFailure])
            : undefined,
        );
      throw new AppError("subscription_render_failed", 409, "当前节点无法生成有效配置。");
    }
    const { target, nodes: outputNodes, processing } = validated;
    return {
      input: { ...result.data, target },
      output: outputNodeSnapshot(outputNodes),
      checks,
      summary: { nodeCount: outputNodes.length, generatedAt: new Date().toISOString() },
      fingerprint: await secretDigest(
        this.env.DATA_ENCRYPTION_KEY,
        JSON.stringify({
          input: { ...result.data, target },
          candidates: prepared.checkedSources,
          managed: prepared.managed,
          nodes: prepared.nodes,
          processing,
        }),
      ),
    };
  }
  token(id: string) {
    return createSubscriptionToken(this.env, id);
  }
  async create(input: SubscriptionInput, key?: string) {
    return idempotent(
      this.env,
      this.repo,
      this.p,
      "POST /subscriptions",
      key,
      input,
      // An explicit routing object, including {}, is already a user choice.
      // Clones and updates retain their original DNS settings.
      (prepare) => this.persistNew(
        input.routing === undefined ? { ...input, routing: { dns: "recommended" } } : input,
        prepare,
      ),
    );
  }
  private async persistNew(
    input: SubscriptionInput,
    prepare: PrepareReceipt,
    readSubscription?: SubscriptionChecks["readSubscription"],
  ) {
    const validated = await this.validate(input),
      id = crypto.randomUUID(),
      token = await this.token(id),
      now = new Date().toISOString();
    const row: SubscriptionRow = {
      id,
      owner_id: this.p.id,
      ...validated.input,
      inputs: JSON.stringify(validated.input.inputs),
      routing: validated.input.routing ? JSON.stringify(validated.input.routing) : null,
      template_recipe_id: validated.input.template?.recipe_id ?? null,
      template_version: validated.input.template?.version ?? null,
      script_recipe_id: validated.input.script?.recipe_id ?? null,
      script_version: validated.input.script?.version ?? null,
      template_params:
        validated.input.template?.params === undefined
          ? null
          : JSON.stringify(validated.input.template.params),
      script_params:
        validated.input.script?.params === undefined
          ? null
          : JSON.stringify(validated.input.script.params),
      status: "active",
      revision: 1,
      base_node_count: validated.summary.nodeCount,
      base_generated_at: validated.summary.generatedAt,
      token_hash: token.hash,
      sealed_token: token.sealed,
      created_at: now,
      updated_at: now,
    };
    if(input.quota || input.disclose_usage || input.expires_at){
      row.quota_policy=JSON.stringify(configure({},input));
      validated.checks.policy=row.quota_policy;
    }
    const response = view(row);
    await prepare(response, "subscription", id);
    const history = await sealSubscriptionHistory(
      this.env,
      {
        subscription_id: id,
        owner_id: this.p.id,
        actor_id: this.p.id,
        action: "created",
        revision: 1,
        created_at: now,
        node_count: validated.summary.nodeCount,
        restored_from: null,
      },
      validated.input,
      validated.output,
    );
    await this.repo.create(
      this.p,
      row,
      { ...validated.checks, readSubscription },
      [history],
    );
    return response;
  }
  async clone(id: string, revision: number, name: string, key?: string) {
    const original = await this.get(id);
    return idempotent(
      this.env,
      this.repo,
      this.p,
      "POST /subscriptions/" + id + "/clone",
      key,
      { revision, name },
      async (prepare) => {
        if (original.revision !== revision)
          throw new AppError(
            "revision_conflict",
            409,
            "订阅已改变，请重新读取。",
          );
        return this.persistNew(
          {
            name,
            quota:original.quota,
            inputs: original.inputs,
            routing: original.routing,
            target: original.target,
            script: original.script,
            template: original.template,
          },
          prepare,
          { id, revision },
        );
      },
    );
  }
  async remove(id: string, revision: number) {
    await this.owned(id);
    await this.repo.remove(this.p, id, revision);
  }
  async update(id: string, revision: number, input: SubscriptionInput) {
    const existing = await this.owned(id);
    try {
      const previousRouting=readRouting(existing);
      if (previousRouting?.custom && !input.routing && input.template !== undefined &&
          (input.template?.recipe_id !== (existing.template_recipe_id ?? undefined) ||
          input.template?.version !== (existing.template_version ?? undefined)))
        throw new AppError("invalid_recipe_template",400,"更换模板时请明确保留或清除订阅内编排。");
      const validated = await this.validate({
        ...input,
        quota: input.quota??(existing.quota_policy?policy(existing).quota:undefined),
        routing: input.routing ?? previousRouting,
        script:
          input.script === undefined && !input.template
            ? subscriptionBinding(existing, "script")
            : input.script,
        template:
          input.template === undefined && !input.script
            ? subscriptionBinding(existing, "template")
            : input.template,
      });
      await this.saveUpdate(existing, revision, validated);
    } catch (error) {
      await recordSubscriptionFailure(this.env, this.p, id, "update", error);
      throw error;
    }
  }
  async saveUpdate(
    existing: SubscriptionRow,
    revision: number,
    validated: Awaited<ReturnType<SubscriptionService["validate"]>>,
    restoredFrom?: string,
  ) {
    const { id, input, checks, summary, history } = await this.prepareUpdate(existing, revision, validated, restoredFrom);
    await this.repo.update(this.p, id, revision, input, checks, summary, history);
  }
  async prepareUpdate(
    existing: SubscriptionRow,
    revision: number,
    validated: Awaited<ReturnType<SubscriptionService["validate"]>>,
    restoredFrom?: string,
  ) {
    const id = existing.id;
    const prior=policy(existing);
    if((validated.input.quota??prior.quota).mode!=="unlimited" &&
      (!validated.checks.managed.length||validated.checks.managed.length!==validated.input.inputs.length))
      throw new AppError("quota_ineligible",409,"请先改为不限额，或只保留自建节点。");
    if(!restoredFrom && (validated.input.quota||validated.input.disclose_usage!==undefined||validated.input.expires_at!==undefined)){
      const next=JSON.stringify(configure(existing,validated.input));
      if(next!==existing.quota_policy){
        validated.checks.policy=next;
        validated.checks.expectedPolicy=existing.quota_policy??null;
        validated.checks.expectedMeter=existing.quota_meter??null;
      }
    }
    const previousHistory = await this.repo.latestHistory(this.p.id, id);
    let previousOutput;
    try {
      previousOutput = previousHistory
        ? await readHistoricalOutput(this.env, previousHistory)
        : null;
    } catch {
      throw new AppError(
        "encrypted_data_unavailable",
        503,
        "历史生成结果无法读取。",
      );
    }
    return {
      id,
      revision,
      input: validated.input,
      checks: validated.checks,
      summary: validated.summary,
      history: [
        await sealSubscriptionHistory(
          this.env,
          {
            subscription_id: id,
            owner_id: this.p.id,
            actor_id: null,
            action: "baseline",
            revision: existing.revision,
            created_at: new Date().toISOString(),
            node_count: existing.base_node_count ?? null,
            restored_from: null,
          },
          {
            name: existing.name,
            inputs: JSON.parse(existing.inputs),
            routing: readRouting(existing),
            target: existing.target,
            template: subscriptionBinding(existing, "template"),
            script: subscriptionBinding(existing, "script"),
          },
        ),
        await sealSubscriptionHistory(
          this.env,
          {
            subscription_id: id,
            owner_id: this.p.id,
            actor_id: this.p.id,
            action: restoredFrom ? "restored" : "updated",
            revision: revision + 1,
            created_at: validated.summary.generatedAt,
            node_count: validated.summary.nodeCount,
            restored_from: restoredFrom ?? null,
          },
          validated.input,
          validated.output,
          previousOutput,
        ),
      ],
    };
  }
  async adjust(id:string,revision:number,input:{period:string;bytes:string},key?:string){
    return idempotent(this.env,this.repo,this.p,"POST /subscriptions/"+id+"/quota-adjustments",key,{revision,...input},async prepare=>{
      const row=await this.owned(id);
      const next=adjust(row,input);
      const result={ok:true};
      await prepare(result,"subscription",id);
      await this.repo.adjust(this.p,id,revision,row.quota_policy!,JSON.stringify(next));
      return result;
    });
  }
  async status(id: string, revision: number, status: "active" | "paused") {
    await this.owned(id);
    await this.repo.setStatus(this.p, id, revision, status);
  }
  async rotate(id: string, revision: number, key?: string) {
    await this.owned(id);
    const execute = async (prepare?: PrepareReceipt) => {
      const links = await subscriptionLinksStore(this.env, this.p).readLinks(this.p, id, revision);
      const token = await this.token(id);
      const named = await Promise.all(links.map(async ({id: linkId}) => ({
        id: linkId, ...await createSubscriptionToken(this.env, id, linkId),
      })));
      const result = { ok: true as const };
      await prepare?.(result, "subscription", id);
      await this.repo.rotate(this.p, id, revision, token.hash, token.sealed, named);
      return result;
    };
    return key ? idempotent(this.env, this.repo, this.p, "POST /subscriptions/" + id + "/credentials/reset",
      key, { revision }, execute) : execute();
  }
  async link(id: string) {
    const row = await this.owned(id);
    const token = await readSubscriptionToken(this.env, id, "default", row);
    await this.repo.assertLink(this.p, id, row.revision);
    return {
      token,
      revision: row.revision,
      status:
        row.status === "paused" || row.default_link_status === "paused"
          ? ("paused" as const)
          : ("active" as const),
    };
  }
}

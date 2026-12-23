import { activeRoutingRules } from "./routing-rules.ts";
import { expandBuiltinRules } from "@palsproxy/subscriptions/template";
import { clientUsage, exhaustedProfile } from "../domain/client-usage.ts";
import { policy, usage } from "../domain/subscription-quota.ts";
import { refreshPeriods } from "../repositories/subscription-period.ts";
import { SourceReader } from "./source-reader.ts";
import { subscriptionStore } from "../repositories/subscription-store.ts";
import type { Source } from "@palsproxy/contracts";
import { clientCompatibilityError } from "./subscription-errors.ts";
import { usageBudgetStore } from "../repositories/usage-budgets.ts";
import type { DeliveryAuthorization } from "../repositories/delivery-authorization.ts";

import { subscriptionBinding, readRouting } from "./subscription-binding.ts";
import { compileStoredRecipe } from "./recipe-compiler.ts";
import { readSubscriptionTemplate } from "./subscription-template.ts";
import { parseTemplateSource } from "@palsproxy/subscriptions/template-source";
import { recipeTemplateSchema } from "@palsproxy/contracts";
import {
  builtinRecipe,
  type SourcePurposeDeclaration,
  RecipeError,
} from "@palsproxy/subscriptions/recipe";
import type { Bindings } from "../types.ts";
import {
  subscriptionDeliveryStore,
  type SubscriptionDeliveryStore,
} from "../repositories/subscription-delivery.ts";
import { SubscriptionOutput } from "./subscription-output.ts";
import type { SubscriptionPrincipal } from "./principal.ts";
import { digest } from "./setup.ts";
import { nowSeconds } from "./auth.ts";
import { AppError } from "./errors.ts";
import {
  type SubscriptionTarget,
  outputInputsSchema,
} from "@palsproxy/contracts";
import { RenderError } from "@palsproxy/subscriptions/render";

export class SubscriptionDownload {
  readonly env: Bindings;
  readonly repo: SubscriptionDeliveryStore;
  constructor(env: Bindings) {
    this.env = env;
    this.repo = subscriptionDeliveryStore(env);
  }
  async resolve(token: string) {
    if (!/^ps_[a-f0-9]{64}$/.test(token))
      throw new AppError("not_found", 404, "订阅链接不存在或已失效。");
    const hash = await digest(token);
    let row = await this.repo.resolve(hash);
    if (row && (policy(row).due ?? Infinity) <= nowSeconds()) {
      await refreshPeriods(this.env, row.id);
      row = await this.repo.resolve(hash);
    }
    if (!row || usage(row).expired)
      throw new AppError("not_found", 404, "订阅链接不存在或已失效。");
    const p: SubscriptionPrincipal = {
      kind: "subscription",
      id: row.owner_id,
      role: row.owner_role,
      hash,
      subscription_id: row.id,
      subscription_revision: row.revision,
      subscription_link_id: row.subscription_link_id,
    };
    // Parsed IDs are checked again against current inputs by SourceReader and the admission transaction.
    const inputs = outputInputsSchema.safeParse(JSON.parse(row.inputs));
    if (!inputs.success)
      throw new AppError("storage_unavailable", 503, "订阅配置不可用。");
    return {
      p,
      row,
      name: row.name,
      target: row.target,
      inputs: inputs.data,
      routing: readRouting(row),
      templateParams: subscriptionBinding(row, "template")?.params,
      scriptParams: subscriptionBinding(row, "script")?.params,
      template: await readSubscriptionTemplate(this.env, p, row),
      script: await readSubscriptionTemplate(this.env, p, row, "script"),
    };
  }
  async generate(
    token: string,
    ip: string | undefined,
    authorization?: DeliveryAuthorization,
    requestedTarget?: SubscriptionTarget,
  ) {
    const {
      p,
      row,
      name,
      target,
      inputs,
      routing,
      template,
      script,
      templateParams,
      scriptParams,
    } = await this.resolve(token);
    // Aggregate across a member's links so creating more subscriptions cannot multiply this limit.
    await this.repo.limit(
      await digest("subscription-download:" + p.id),
      nowSeconds(),
      60,
      120,
    );
    await usageBudgetStore(this.env).admit("requests");
    const format = requestedTarget ?? target;
    const finalRow = async () => {
      const fresh = await this.repo.resolve(p.hash);
      if (
        !fresh ||
        fresh.id !== row.id ||
        fresh.revision !== row.revision ||
        usage(fresh).expired
      )
        throw new AppError("not_found", 404, "订阅链接不存在或已失效。");
      return fresh;
    };
    if (usage(row).exhausted) {
      const reader = new SourceReader(this.env, p);
      const declarations: SourcePurposeDeclaration[] = [];
      const sources = await reader.availableMany(inputs.map(input => input.source_id));
      for (const [index, input] of inputs.entries()) {
        const source = sources[index];
        if (!source && !input.required) continue;
        if (source?.kind !== "managed")
          throw new AppError(
            "subscription_required_source",
            409,
            "必选来源当前不可用。",
          );
        if (source.purposes?.length)
          declarations.push({ id: source.id, purposes: source.purposes });
      }
      if (authorization)
        await subscriptionStore(this.env, authorization.principal).assertLink(
          authorization.principal,
          row.id,
          row.revision,
        );
      const live = await finalRow();
      if (!usage(live).exhausted)
        throw new AppError("revision_conflict", 409, "额度已改变，请刷新。");
      const info = clientUsage(live, [], format);
      const { sets } = await activeRoutingRules(this.env);
      let rules = routing?.custom?.rules;
      if (!rules && !script) {
        if (!template)
          rules = builtinRecipe(
            [],
            [],
            undefined,
            declarations,
            format,
            routing, sets,
          ).rules;
        else if (template.kind === "template") {
          const parsed = recipeTemplateSchema.safeParse(
            parseTemplateSource(template),
          );
          if (parsed.success && !parsed.data.parameter_bindings)
            rules = parsed.data.rules;
        }
      }
      return {
        name,
        target: format,
        node_count: 0,
        source_ids: [],
        omitted: [],
        info,
        text:
          (info.comments ?? "") +
          exhaustedProfile(format, this.env.APP_ORIGIN, rules && expandBuiltinRules(rules, sets)),
      };
    }
    try {
      let delivered: Source[] = [];
      const output = await new SubscriptionOutput(this.env, p).generate(
        inputs,
        ip,
        true,
        undefined,
        template || script || routing?.custom
          ? {
              deterministic: !script && (!template || template.kind === "template"),
              compile: (nodes, sets) => compileStoredRecipe(
                this.env,
                template ?? script,
                nodes,
                template ? script : undefined,
                template ? templateParams : scriptParams,
                scriptParams,
                { sets, custom: routing?.custom, target: requestedTarget ?? target, inputs },
              ),
            }
          : undefined,
        authorization,
        requestedTarget ?? target,
        routing,
        (sources) => {
          delivered = sources;
        },
      );
      const live = await finalRow();
      if (
        usage(live).exhausted ||
        (policy(live).limit !== null &&
          delivered.some((s) => s.kind !== "managed"))
      )
        throw new AppError(
          "revision_conflict",
          409,
          "订阅状态已改变，请刷新。",
        );
      const info = clientUsage(live, delivered, format);
      const text = (info.comments ?? "") + output.text;
      return {
        ...output,
        name,
        info,
        text:
          new TextEncoder().encode(text).length <= 1048576 ? text : output.text,
      };
    } catch (error) {
      const compatibility = clientCompatibilityError(error);
      if (compatibility) throw compatibility;
      if (error instanceof RenderError || error instanceof RecipeError)
        throw new AppError(
          "subscription_render_failed",
          409,
          "当前节点无法生成有效配置。",
        );
      throw error;
    }
  }
}

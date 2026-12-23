import { subscriptionHistoryStore } from "../repositories/subscription-history-store.ts";
import { clientCompatibilityError, SubscriptionPreviewFormatError } from "./subscription-errors.ts";
import { SubscriptionDownload } from "./subscription-download.ts";
import { subscriptionFullConfigurationSchema, type SubscriptionTarget } from "@palsproxy/contracts";
import { subscriptionConfigurationSchema } from "@palsproxy/contracts";
import { RenderError } from "@palsproxy/subscriptions/render";
import {
  renderRedactedSubscription,
  configurationContent,
} from "@palsproxy/subscriptions/output";
import { filteredBuiltinRecipe, RecipeError } from "@palsproxy/subscriptions/recipe";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { SubscriptionService } from "./subscriptions.ts";
import { subscriptionFormatCompatibility, SubscriptionOutput } from "./subscription-output.ts";
import { RecipeService } from "./recipes.ts";
import { compileStoredRecipe } from "./recipe-compiler.ts";
import { AppError } from "./errors.ts";

export class SubscriptionConfigurationService {
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  async full(id: string, ip: string | undefined, target?: SubscriptionTarget) {
    const subscriptions = new SubscriptionService(this.env, this.p);
    const link = await subscriptions.link(id);
    const result = await new SubscriptionDownload(this.env).generate(
      link.token,
      ip,
      { principal: this.p, subscription_id: id, revision: link.revision },
      target,
    );
    return subscriptionFullConfigurationSchema.parse({
      subscription_id: id,
      revision: link.revision,
      ...configurationContent(result.target, result.text),
      generated_at: new Date().toISOString(),
      redacted: false,
      distribution_checked: true,
      omitted: result.omitted,
    });
  }
  async preview(id: string, requestedTarget?: SubscriptionTarget) {
    const subscriptions = new SubscriptionService(this.env, this.p);
    const saved = await subscriptions.get(id);
    const target = requestedTarget ?? saved.target;
    const recipes = new RecipeService(this.env, this.p);
    const template = saved.template
      ? await recipes.read(saved.template.recipe_id, saved.template.version)
      : undefined;
    const script = saved.script
      ? await recipes.read(saved.script.recipe_id, saved.script.version)
      : undefined;
    const prepared = await new SubscriptionOutput(this.env, this.p).prepare(
      saved.inputs,
    );
    // Recheck before returning either a rendered configuration or a diagnosis containing node names.
    const assertCurrent = () => subscriptionHistoryStore(this.env, this.p).assertCurrent(
      this.p,
      id,
      saved.revision,
      {
        sources: prepared.checkedSources,
        managed: prepared.managed,
        recipes: [saved.template, saved.script]
          .filter(
            (binding): binding is NonNullable<typeof binding> =>
              binding != null,
          )
          .map((binding) => ({
            recipe_id: binding.recipe_id,
            version: binding.version,
          })),
      },
    );
    const compatibility = subscriptionFormatCompatibility(saved.inputs, prepared.nodes, target);
    if (compatibility.failure) {
      await assertCurrent();
      throw new SubscriptionPreviewFormatError(compatibility.failure, compatibility.incompatible);
    }
    const nodes = compatibility.nodes;
    let yaml: string;
    let routing: { nodes: number; groups: number; specific_rules: number } | undefined;
    try {
      const primary = template ?? script;
      const compiled = primary || saved.routing?.custom
        ? await compileStoredRecipe(
            this.env,
            primary?.bundle.payload,
            nodes,
            template ? script?.bundle.payload : undefined,
            (saved.template ?? saved.script)?.params,
            saved.script?.params,
            { sets: prepared.ruleBook.sets, custom: saved.routing?.custom, target, inputs: saved.inputs },
          )
        : undefined;
      const recipe = compiled?.plan ?? filteredBuiltinRecipe(nodes, prepared.nodes, prepared.purposeSources, target, saved.routing, prepared.ruleBook.sets);
      yaml = renderRedactedSubscription(
        target,
        nodes,
        recipe,
        compiled?.settings,
        {
          dns: saved.routing?.dns, appendNodeId: saved.routing?.append_node_id,
          onPlan(plan) {
            routing = {
              nodes: plan.nodes.length,
              groups: plan.groups.length,
              specific_rules: plan.rules.length - 1, // Validated plans end with exactly one MATCH.
            };
          },
          onList(count) { routing = { nodes: count, groups: 0, specific_rules: 0 }; },
        },
      );
    } catch (error) {
      const compatibility = clientCompatibilityError(error);
      if (compatibility) throw compatibility;
      if (error instanceof RecipeError || error instanceof RenderError)
        throw new AppError(
          "subscription_render_failed",
          409,
          "当前配置无法生成，请检查来源和处理设置。",
        );
      throw error;
    }
    await assertCurrent();
    return subscriptionConfigurationSchema.parse({
      subscription_id: id,
      revision: saved.revision,
      ...configurationContent(target, yaml),
      generated_at: new Date().toISOString(),
      redacted: true,
      routing,
      distribution_checked: false,
      omitted: [
        ...prepared.omitted,
        ...Array.from(compatibility.skipped, (source_id) => ({ source_id, reason: "incompatible_protocol" })),
      ],
      incompatible: compatibility.incompatible,
    });
  }
}

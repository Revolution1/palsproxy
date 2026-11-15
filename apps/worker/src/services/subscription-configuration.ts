import { subscriptionHistoryStore } from "../repositories/subscription-history-store.ts";
import { clientCompatibilityError } from "./subscription-errors.ts";
import { SubscriptionDownload } from "./subscription-download.ts";
import { subscriptionFullConfigurationSchema } from "@palsproxy/contracts";
import { subscriptionConfigurationSchema } from "@palsproxy/contracts";
import { RenderError } from "@palsproxy/subscriptions/render";
import {
  renderRedactedSubscription,
  configurationContent,
} from "@palsproxy/subscriptions/output";
import { RecipeError } from "@palsproxy/subscriptions/recipe";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { SubscriptionService } from "./subscriptions.ts";
import { SubscriptionOutput } from "./subscription-output.ts";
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
  async full(id: string, ip: string | undefined) {
    const subscriptions = new SubscriptionService(this.env, this.p);
    const link = await subscriptions.link(id);
    const result = await new SubscriptionDownload(this.env).generate(
      link.token,
      ip,
      { principal: this.p, subscription_id: id, revision: link.revision },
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
  async preview(id: string) {
    const subscriptions = new SubscriptionService(this.env, this.p);
    const saved = await subscriptions.get(id);
    subscriptions.scope("sources:read");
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
    let yaml: string;
    try {
      const primary = template ?? script;
      const compiled = primary
        ? await compileStoredRecipe(
            this.env,
            primary.bundle.payload,
            prepared.nodes,
            template ? script?.bundle.payload : undefined,
            (saved.template ?? saved.script)?.params,
            saved.script?.params,
          )
        : undefined;
      yaml = renderRedactedSubscription(
        saved.target,
        prepared.nodes,
        compiled?.plan,
        compiled?.settings,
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
    // This single final transaction protects both the generated inputs and the saved subscription revision.
    await subscriptionHistoryStore(this.env, this.p).assertCurrent(
      this.p,
      id,
      saved.revision,
      {
        sources: prepared.candidates,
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
    return subscriptionConfigurationSchema.parse({
      subscription_id: id,
      revision: saved.revision,
      ...configurationContent(saved.target, yaml),
      generated_at: new Date().toISOString(),
      redacted: true,
      distribution_checked: false,
      omitted: prepared.omitted,
    });
  }
}

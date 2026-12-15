import { clientCompatibilityError } from "./subscription-errors.ts";
import { usageBudgetStore } from "../repositories/usage-budgets.ts";
import type { DeliveryAuthorization } from "../repositories/delivery-authorization.ts";

import { subscriptionBinding, readRouting } from "./subscription-binding.ts";
import { compileStoredRecipe } from "./recipe-compiler.ts";
import { readSubscriptionTemplate } from "./subscription-template.ts";
import { RecipeError } from "@palsproxy/subscriptions/recipe";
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
import { type SubscriptionTarget, outputInputsSchema } from "@palsproxy/contracts";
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
    const hash = await digest(token),
      row = await this.repo.resolve(hash);
    if (!row) throw new AppError("not_found", 404, "订阅链接不存在或已失效。");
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
    try {
      const output = await new SubscriptionOutput(this.env, p).generate(
        inputs,
        ip,
        true,
        undefined,
        template || script || routing?.custom
          ? (nodes) =>
              compileStoredRecipe(
                this.env,
                template ?? script,
                nodes,
                template ? script : undefined,
                template ? templateParams : scriptParams,
                scriptParams,
                { custom: routing?.custom, target: requestedTarget ?? target },
              )
          : undefined,
        authorization,
        requestedTarget ?? target,
        routing,
      );
      return { ...output, name };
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

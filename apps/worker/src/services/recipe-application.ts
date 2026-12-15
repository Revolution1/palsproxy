import { recipeApplicationPreviewSchema } from "@palsproxy/contracts";
import { secretDigest } from "../crypto/secrets.ts";
import type { SubscriptionUpdate } from "../repositories/subscriptions.ts";
import type { Bindings } from "../types.ts";
import { AppError } from "./errors.ts";
import type { Principal } from "./principal.ts";
import { RecipeService } from "./recipes.ts";
import { subscriptionBinding, readRouting } from "./subscription-binding.ts";
import { SubscriptionService } from "./subscriptions.ts";

export class RecipeApplicationService {
  private readonly subscriptions: SubscriptionService;

  private readonly env: Bindings;
  private readonly actor: Principal;

  constructor(env: Bindings, actor: Principal) {
    this.env = env;
    this.actor = actor;
    this.subscriptions = new SubscriptionService(env, actor);
  }

  private async review(id: string, version: number) {
    const recipe = await new RecipeService(this.env, this.actor).read(id, version);
    const application = { recipe_id: id, kind: recipe.kind, version };
    const targets = await this.subscriptions.repo.applicationTargets(this.actor, application);
    const token = await secretDigest(this.env.DATA_ENCRYPTION_KEY, JSON.stringify([
      "recipe-application", this.actor.id, this.actor.key_id ?? null, application, targets,
    ]));
    return { application, targets, token };
  }

  async preview(id: string, version: number) {
    const { targets, token } = await this.review(id, version);
    return recipeApplicationPreviewSchema.parse({
      subscriptions: targets.map(({ id, name, status }) => ({ id, name, status })),
      impact_token: token,
    });
  }

  async apply(id: string, version: number, token: string) {
    const current = await this.review(id, version);
    if (token !== current.token)
      throw new AppError("revision_conflict", 409, "受影响的订阅已变化，请重新检查。");
    const changes: SubscriptionUpdate[] = [];
    for (const target of current.targets) {
      const existing = await this.subscriptions.owned(target.id);
      if (existing.revision !== target.revision)
        throw new AppError("revision_conflict", 409, "订阅已修改，请重新检查。");
      const template = subscriptionBinding(existing, "template");
      const script = subscriptionBinding(existing, "script");
      const old = current.application.kind === "template" ? template : script;
      const binding = { ...old, recipe_id: id, version };
      try {
        if (readRouting(existing)?.custom)
          throw new AppError("invalid_recipe_template", 409, "请在订阅中检查本地修改后再更新版本。");
        const validated = await this.subscriptions.validate({
          name: existing.name,
          inputs: JSON.parse(existing.inputs),
          routing: readRouting(existing),
          target: existing.target,
          template: current.application.kind === "template" ? binding : template,
          script: current.application.kind === "script" ? binding : script,
        });
        changes.push(await this.subscriptions.prepareUpdate(existing, target.revision, validated));
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        const prefix = ["subscriptions", target.id];
        const fields = error.fields?.length
          ? error.fields.map((field) => ({ ...field, path: [...prefix, ...field.path] }))
          : [{ path: prefix, code: "invalid_input" as const }];
        throw new AppError(error.code, error.status, error.message, error.retryable, fields);
      }
    }
    if (changes.length)
      await this.subscriptions.repo.applyRecipe(this.actor, current.application, changes);
    return { ok: true as const };
  }
}

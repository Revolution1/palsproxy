import { recordSubscriptionFailure } from "./subscription-failures.ts";
import { diagnoseSubscriptionDependencies } from "./subscription-dependencies.ts";
import {
  issueRestoreConfirmation,
  readRestoreConfirmation,
} from "./subscription-restore-confirmation.ts";
import { idempotent } from "./idempotency.ts";
import {
  subscriptionInputSchema,
  subscriptionRestorePreviewSchema,
  type z,
} from "@palsproxy/contracts";
import { subscriptionChanges } from "@palsproxy/subscriptions/changes";
import type { SubscriptionChecks } from "../repositories/subscription-checks.ts";

import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { SubscriptionService } from "./subscriptions.ts";
import { SubscriptionHistoryService } from "./subscription-history.ts";
import { subscriptionHistoryStore } from "../repositories/subscription-history-store.ts";
import { AppError } from "./errors.ts";

/** Historical specifications are proposals; current authorization and validation still apply. */
export class SubscriptionRestoreService {
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  async preview(id: string, historyId: string) {
    const subscriptions = new SubscriptionService(this.env, this.p);
    const saved = await subscriptions.get(id);
    const history = (
      await new SubscriptionHistoryService(this.env, this.p).read(
        id,
        "",
        historyId,
      )
    ).detail!;
    const current = subscriptionInputSchema.parse({
      name: saved.name,
      inputs: saved.inputs,
      target: saved.target,
      template: saved.template ?? null,
      script: saved.script ?? null,
    });
    // Absence in an old snapshot means no binding, not "retain today's binding".
    const historical = {
      ...history.input,
      template: history.input.template ?? null,
      script: history.input.script ?? null,
    };
    let validation: z.infer<
      typeof subscriptionRestorePreviewSchema
    >["validation"];
    let checks: SubscriptionChecks = { sources: [], managed: [], recipes: [] };
    let dependencyIssues: z.infer<
      typeof subscriptionRestorePreviewSchema
    >["dependency_issues"] = [];
    let confirmation: {
      preview_token: string | null;
      expires_at: string | null;
    } = { preview_token: null, expires_at: null };
    try {
      const result = await subscriptions.validate(historical);
      validation = { status: "valid", node_count: result.summary.nodeCount };
      checks = result.checks;
      confirmation = await issueRestoreConfirmation(
        this.env,
        this.p,
        id,
        historyId,
        saved.revision,
        result.fingerprint,
      );
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      const code =
        error.code === "not_found" ? "dependency_unavailable" : error.code;
      const parsed =
        subscriptionRestorePreviewSchema.shape.validation.safeParse({
          status: "blocked",
          code,
        });
      if (!parsed.success) throw error;
      validation = parsed.data;
      dependencyIssues = await diagnoseSubscriptionDependencies(
        this.env,
        this.p,
        historical,
      );
    }
    await subscriptionHistoryStore(this.env, this.p).assertCurrent(
      this.p,
      id,
      saved.revision,
      checks,
    );
    return subscriptionRestorePreviewSchema.parse({
      ...confirmation,
      subscription_id: id,
      history_id: historyId,
      current_revision: saved.revision,
      history_revision: history.revision,
      current,
      historical,
      changes: subscriptionChanges(current, historical),
      validation,
      dependency_issues: dependencyIssues,
      distribution_checked: false,
      generated_at: new Date().toISOString(),
    });
  }
  async restore(
    id: string,
    historyId: string,
    revision: number,
    token: string,
    key?: string,
  ) {
    const subscriptions = new SubscriptionService(this.env, this.p);
    subscriptions.scope("subscriptions:write");
    const current = await subscriptions.get(id);
    const historyRepo = subscriptionHistoryStore(this.env, this.p);
    await historyRepo.assertCurrent(
      this.p,
      id,
      current.revision,
      undefined,
      true,
    );
    try {
      return await idempotent(
        this.env,
        subscriptions.repo,
        this.p,
        "POST /subscriptions/" + id + "/history/" + historyId + "/restore",
        key,
        { revision, token },
        async (prepare) => {
          const confirmation = await readRestoreConfirmation(
            this.env,
            this.p,
            id,
            historyId,
            token,
          );
          if (
            confirmation.revision !== revision ||
            current.revision !== revision
          )
            throw new AppError(
              "revision_conflict",
              409,
              "订阅已改变，请重新对比。",
            );
          const history = (
            await new SubscriptionHistoryService(this.env, this.p).read(
              id,
              "",
              historyId,
            )
          ).detail!;
          const validated = await subscriptions.validate({
            ...history.input,
            template: history.input.template ?? null,
            script: history.input.script ?? null,
          });
          if (validated.fingerprint !== confirmation.fingerprint)
            throw new AppError(
              "revision_conflict",
              409,
              "来源或处理结果已改变，请重新对比。",
            );
          validated.checks.readSubscription = { id, revision };
          const existing = await subscriptions.owned(id);
          const response = {
            subscription_id: id,
            history_id: historyId,
            revision: revision + 1,
          };
          await prepare(response, "subscription_restore", id);
          await subscriptions.saveUpdate(
            existing,
            revision,
            validated,
            historyId,
          );
          return response;
        },
      );
    } catch (error) {
      await recordSubscriptionFailure(this.env, this.p, id, "restore", error);
      throw error;
    }
  }
}

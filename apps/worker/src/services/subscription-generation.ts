import {refreshPeriods} from "../repositories/subscription-period.ts";
import {policy,usage} from "../domain/subscription-quota.ts";
import {
  subscriptionGenerationStore,
  type SubscriptionGenerationStore,
} from "../repositories/subscription-generation-store.ts";
import { compatibleSubscriptionNodes, SubscriptionOutput } from "./subscription-output.ts";
import { readSubscriptionTemplate } from "./subscription-template.ts";
import { subscriptionBinding, readRouting } from "./subscription-binding.ts";
import { compileStoredRecipe } from "./recipe-compiler.ts";
import {
  compareOutputNodes,
  outputNodeSnapshot,
  outputNodesSchema,
} from "./subscription-output-history.ts";
import { filteredBuiltinRecipe, prepareRecipe } from "@palsproxy/subscriptions/recipe";
import { renderSubscription } from "@palsproxy/subscriptions/output";
import { outputInputsSchema } from "@palsproxy/contracts";
import { secretDigest, seal, unseal } from "../crypto/secrets.ts";
import type { Bindings } from "../types.ts";
import type { GenerationPrincipal } from "./principal.ts";
import { AppError, usageConstraintError } from "./errors.ts";
const purpose = (p: GenerationPrincipal, fingerprint: string) =>
  JSON.stringify([
    "subscription-generation-output",
    p.id,
    p.subscription_id,
    fingerprint,
  ]);
const failureCodes = new Set([
  "usage_budget_exceeded",
  "usage_content_limit",
  "subscription_empty",
  "subscription_required_source",
  "subscription_render_failed",
  "encrypted_data_unavailable",
  "storage_unavailable",
  "revision_conflict",
]);
/** Internal task executor; no HTTP credentials, no IP admission and no rendered output escapes. */
export class SubscriptionGenerationService {
  readonly env: Bindings;
  readonly repo: SubscriptionGenerationStore;
  constructor(env: Bindings) {
    this.env = env;
    this.repo = subscriptionGenerationStore(env);
  }
  async execute(p: GenerationPrincipal) {
    try {
      const previous = await this.repo.current(p);
      let row = await this.repo.snapshot(p);
      if(row && (policy(row).due??Infinity)<=Date.now()/1000){
        await refreshPeriods(this.env,row.id);
        row=await this.repo.snapshot(p);
      }
      if (!row || row.revision !== p.subscription_revision)
        return this.repo.discard(p);
      if(usage(row).expired||usage(row).exhausted)throw new AppError("subscription_empty",409,"订阅当前不可用。");
      const prepared = await new SubscriptionOutput(this.env, p).prepare(
        outputInputsSchema.parse(JSON.parse(row.inputs)),
      );
      if(policy(row).limit!==null&&[...prepared.catalog.values()].some(s=>s.kind!=="managed"))throw new AppError("subscription_required_source",409,"有限额的订阅只能使用自建节点。");
      const { nodes } = compatibleSubscriptionNodes(prepared.inputs, prepared.nodes, row.target);
      const template = await readSubscriptionTemplate(this.env, p, row);
      const script = await readSubscriptionTemplate(this.env, p, row, "script");
      const routing = readRouting(row);
      const compiled =
        template || script || routing?.custom
          ? await compileStoredRecipe(
              this.env,
              template ?? script,
              nodes,
              template ? script : undefined,
              subscriptionBinding(row, template ? "template" : "script")
                ?.params,
              subscriptionBinding(row, "script")?.params,
              { sets: prepared.ruleBook.sets, custom: routing?.custom, target: row.target, inputs: prepared.inputs },
            )
          : undefined;
      const text = renderSubscription(
        row.target,
        nodes,
        compiled?.plan ?? filteredBuiltinRecipe(nodes, prepared.nodes, prepared.purposeSources, row.target, routing, prepared.ruleBook.sets),
        compiled?.settings,
        { dns: routing?.dns, appendNodeId: routing?.append_node_id },
      );
      const output = outputNodeSnapshot(
        compiled
          ? prepareRecipe(nodes, compiled.plan).nodes
          : nodes,
      );
      const fingerprint = await secretDigest(
        this.env.DATA_ENCRYPTION_KEY,
        JSON.stringify([text, prepared.omitted]),
      );
      const before =
        previous.output_ciphertext && previous.fingerprint
          ? outputNodesSchema.parse(
              JSON.parse(
                await unseal(
                  this.env.DATA_ENCRYPTION_KEY,
                  previous.output_ciphertext,
                  purpose(p, previous.fingerprint),
                ),
              ),
            )
          : null;
      return await this.repo.finish(
        p,
        {
          status: "succeeded",
          error_code: null,
          node_count: output.length,
          fingerprint,
          output_ciphertext: await seal(
            this.env.DATA_ENCRYPTION_KEY,
            JSON.stringify(output),
            purpose(p, fingerprint),
          ),
          node_changes: before ? compareOutputNodes(before, output) : null,
        },
        { sources: prepared.checkedSources, managed: prepared.managed },
      );
    } catch (error) {
      // Only stable application codes are stored, never messages, source code or connection details.
      const normalized = usageConstraintError(error) ?? error;
      const code =
        normalized instanceof AppError && failureCodes.has(normalized.code)
          ? normalized.code
          : "subscription_render_failed";
      return this.repo.finish(p, {
        status: "failed",
        error_code: code,
        node_count: null,
        fingerprint: null,
        output_ciphertext: null,
        node_changes: null,
      });
    }
  }
  async runRequested(id: string) {
    const [claim] = await this.repo.claim(1, id);
    return claim ? this.execute(claim) : false;
  }
  async runPending(limit = 5, { requestedOnly = false } = {}) {
    if (!requestedOnly) await this.repo.initialize();
    const claims = await this.repo.claim(limit, undefined, requestedOnly);
    for (const claim of claims) await this.execute(claim);
    return { attempted: claims.length };
  }
}

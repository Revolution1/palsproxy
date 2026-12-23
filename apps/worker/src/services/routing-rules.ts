import {
  routingRuleSetsSchema,
  type RoutingRules,
  type RoutingRuleSets,
  type RoutingRulesInput,
} from "@palsproxy/contracts";
import { defaultRuleSets } from "@palsproxy/subscriptions/recipe";
import {
  readRoutingRules,
  saveRoutingRules,
} from "../repositories/routing-rules.ts";
import type { Bindings } from "../types.ts";
import { AppError } from "./errors.ts";
import { type Principal, requireManager } from "./principal.ts";

// Recheck storage on each generation. Never rely on process lifetime or reuse
// a revision from another binding without matching its exact content.
const baseline = routingRuleSetsSchema.parse(defaultRuleSets);
const baselineText = JSON.stringify(baseline);
let cached:
  { revision: number; text: string; sets: RoutingRuleSets } | undefined;
function decode(text: string | null) {
  if (text === null) return baseline;
  try {
    return routingRuleSetsSchema.parse(JSON.parse(text));
  } catch {
    throw new AppError(
      "storage_unavailable",
      503,
      "内置规则集损坏，请恢复后重试。",
    );
  }
}

export async function activeRoutingRules(
  env: Bindings,
  history = false,
): Promise<RoutingRules> {
  const { revision, active_rules, previous_rules } = await readRoutingRules(
    env,
    history,
  );
  const sets =
    cached?.revision === revision && cached.text === active_rules
      ? cached.sets
      : decode(active_rules);
  if (active_rules !== null && cached?.sets !== sets)
    cached = { revision, text: active_rules, sets };
  return {
    revision,
    sets,
    ...(history && revision > 1 ? { previous: decode(previous_rules) } : {}),
  };
}

export async function changeRoutingRules(
  env: Bindings,
  p: Principal,
  revision: number,
  input: RoutingRulesInput,
  preview: boolean,
): Promise<RoutingRules> {
  requireManager(p);
  const current = await activeRoutingRules(env, true);
  if (current.revision !== revision)
    throw new AppError("revision_conflict", 409, "规则已更新，请刷新后重试。");
  const sets = "rollback" in input ? current.previous : input.sets;
  if (!sets) throw new AppError("invalid_input", 400, "没有可回退的版本。");
  const text = JSON.stringify(sets);
  if (text === JSON.stringify(current.sets)) return current;
  if (!preview)
    await saveRoutingRules(
      env,
      p,
      revision,
      text === baselineText ? null : text,
    );
  return { revision: revision + 1, sets, previous: current.sets };
}

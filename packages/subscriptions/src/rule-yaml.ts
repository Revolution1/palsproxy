import { isMap, isScalar, isSeq, LineCounter, parseDocument } from "yaml";
import { customRuleSchema, type CustomRouting } from "@palsproxy/contracts";

type Rules = NonNullable<CustomRouting["rules"]>;
type Policy = Rules[number]["policy"];
type Groups = Pick<CustomRouting["groups"][number], "id" | "name">[];
type Problem =
  "yaml" | "structure" | "limit" | "rule" | "outlet" | "match" | "comment";
type Result = { rules: Rules } | { error: Problem; line: number };

// Use readable names unless they would change meaning on a round trip.
export function ruleOutlets(groups: Groups) {
  const outlets = new Map<string, Policy>([
    ["DIRECT", { kind: "builtin", name: "DIRECT" }],
    ["REJECT", { kind: "builtin", name: "REJECT" }],
  ]);
  for (const { name, id } of groups) {
    const key =
      /^(?:DIRECT$|REJECT$|group:|node:)/.test(name) ||
      groups.some((g) => g.name === name && g.id !== id)
        ? "group:" + id
        : name;
    outlets.set(key, { kind: "group", id });
  }
  return outlets;
}

export function formatRuleYaml(rules: Rules, groups: Groups) {
  const names = new Map<string, string>();
  for (const [name, policy] of ruleOutlets(groups))
    if (policy.kind === "group") names.set(policy.id, name);
  const lines = ["rules:"];
  for (const r of rules) {
    const p = r.policy;
    const outlet =
      p.kind === "builtin"
        ? p.name
        : p.kind === "node"
          ? "node:" + p.ref
          : (names.get(p.id) ?? "group:" + p.id);
    const value =
      r.type === "MATCH"
        ? "MATCH," + outlet
        : [r.type, r.value, outlet].join(",");
    if (r.comment)
      for (const line of r.comment.split("\n")) lines.push("  # " + line);
    lines.push("  - '" + value.replaceAll("'", "''") + "'");
  }
  return lines.join("\n");
}

// Inspect only scalar entries. Never expand aliases or interpret a full client profile.
export function parseRuleYaml(
  source: string,
  groups: Groups,
  nodeRefs: Set<string>,
): Result {
  if (source.length > 1024 * 1024) return { error: "limit", line: 1 };
  const counter = new LineCounter();
  const at = (offset = 0) => counter.linePos(offset).line || 1;
  try {
    const doc = parseDocument(source, {
      lineCounter: counter,
      logLevel: "error",
      resolveKnownTags: false,
    });
    const problem = doc.errors[0] ?? doc.warnings[0];
    if (problem) return { error: "yaml", line: at(problem.pos[0]) };
    const root = doc.contents;
    const pair = isMap(root) ? root.items[0] : undefined;
    const key = pair?.key;
    if (
      isMap(root) &&
      (root.items.length !== 1 || !isScalar(key) || key.value !== "rules")
    )
      return { error: "structure", line: at(root.range?.[0]) };
    const list = pair ? pair.value : root;
    return parseRuleList(
      list,
      groups,
      nodeRefs,
      at,
      [
        doc.commentBefore,
        isMap(root) && root.commentBefore,
        isScalar(key) && key.commentBefore,
      ],
      [isMap(root) && root.comment, doc.comment],
    );
  } catch {
    return { error: "yaml", line: 1 };
  }
}

// A full draft resolves fixed nodes against its proposed sources after parsing.
export function parseRuleList(
  list: unknown,
  groups: Groups,
  nodeRefs: Set<string> | undefined,
  at: (offset?: number) => number,
  before: unknown[] = [],
  after: unknown[] = [],
): Result {
  if (!isSeq(list)) return { error: "structure", line: 1 };
  if (!list.items.length || list.items.length > 2000)
    return { error: "limit", line: at(list.range?.[0]) };
  const outlets = ruleOutlets(groups);
  for (const g of groups)
    outlets.set("group:" + g.id, { kind: "group", id: g.id });
  const rules: Rules = [];
  for (const [i, item] of list.items.entries()) {
    const line = at(isScalar(item) ? item.range?.[0] : list.range?.[0]);
    if (!isScalar(item) || typeof item.value !== "string")
      return { error: "rule", line };
    const parts = item.value.split(",").map((s) => s.trim());
    const type = parts[0];
    const last = i === list.items.length - 1;
    if ((type === "MATCH") !== last) return { error: "match", line };
    if (parts.length !== (last ? 2 : 3)) return { error: "rule", line };
    const outlet = parts.at(-1)!;
    const policy =
      outlet.startsWith("node:") && (!nodeRefs || nodeRefs.has(outlet.slice(5)))
        ? { kind: "node", ref: outlet.slice(5) }
        : outlets.get(outlet);
    if (!policy) return { error: "outlet", line };
    const notes = [
      ...(!i ? [...before, list.commentBefore] : []),
      item.commentBefore,
      item.comment,
      ...(last ? [list.comment, ...after] : []),
    ];
    const comment = notes
      .filter(Boolean)
      .join("\n")
      .split("\n")
      .map((s) => s.trim())
      .join("\n")
      .trim();
    if (comment.length > 512) return { error: "comment", line };
    const result = customRuleSchema.safeParse({
      type,
      ...(!last ? { value: parts[1] } : {}),
      policy,
      ...(comment ? { comment } : {}),
    });
    if (!result.success) return { error: "rule", line };
    rules.push(result.data);
  }
  return { rules };
}

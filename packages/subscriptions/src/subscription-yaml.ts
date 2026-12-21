import {
  isAlias,
  isMap,
  isScalar,
  isSeq,
  LineCounter,
  parseDocument,
  stringify,
  visit,
} from "yaml";
import {
  clientDnsSchema,
  groupOptions,
  customRoutingSchema,
  outputInputsSchema,
  sourceAliasSchema,
  z,
  type ClientDns,
  type OutputInputs,
  type CustomRouting,
} from "@palsproxy/contracts";
import { formatRuleYaml, parseRuleList } from "./rule-yaml.ts";

type Plan = Required<CustomRouting>;
type Member = Plan["groups"][number]["members"][number];
export type DocumentDraft = {
  inputs: OutputInputs;
  dns?: ClientDns;
  plan?: Plan;
};
type Problem =
  | "yaml"
  | "dns"
  | "structure"
  | "limit"
  | "rule"
  | "outlet"
  | "match"
  | "comment"
  | "input"
  | "group"
  | "cycle"
  | "binding"
  | "annotation"
  | "unknown";
type Result = { error: Problem; line: number } | { draft: DocumentDraft };
export function inputKey(input: OutputInputs[number], i: number) {
  return input.source_alias ?? "@" + (i + 1);
}
function exportMember(m: Member) {
  switch (m.kind) {
    case "builtin":
      return { builtin: m.name };
    case "node":
      return { node: m.ref };
    case "group":
      return { group: m.id };
    case "nodes": {
      const { kind, source_alias, ...rest } = m;
      return source_alias
        ? { source: source_alias, ...rest }
        : Object.keys(rest).length
          ? rest
          : { all: true };
    }
  }
}
export function formatSubscriptionYaml({ inputs, dns, plan }: DocumentDraft) {
  const sources = Object.fromEntries(
    inputs.map((x, i) => [
      inputKey(x, i),
      {
        ref: x.source_id,
        required: x.required,
        select:
          x.selector.mode === "all" && !x.selector.excluded_node_ids
            ? "all"
            : x.selector,
        ...(x.output_aliases ? { rename: x.output_aliases } : {}),
      },
    ]),
  );
  const groups = plan?.groups.map(({ members, ...g }) => ({
    ...g,
    members: members.map(exportMember),
  }));
  return (
    stringify(
      { sources, ...(dns && { dns }), ...(groups ? { groups } : {}) },
      { lineWidth: 0 },
    ) + (plan ? formatRuleYaml(plan.rules, plan.groups) + "\n" : "")
  );
}
const member = z.union([
  z
    .object({ node: z.string() })
    .strict()
    .transform((x) => ({ kind: "node", ref: x.node })),
  z
    .object({ group: z.string() })
    .strict()
    .transform((x) => ({ kind: "group", id: x.group })),
  z
    .object({ builtin: z.string() })
    .strict()
    .transform((x) => ({ kind: "builtin", name: x.builtin })),
  z
    .object({ all: z.literal(true) })
    .strict()
    .transform(() => ({ kind: "nodes" })),
  z
    .object({
      source: sourceAliasSchema.optional(),
      source_id: z.uuid().optional(),
      region: z.string().optional(),
      upstream_group: z.string().optional(),
      preserve_group: z.literal(true).optional(),
      group_by_region: z.literal(true).optional(),
      protocol: z.string().optional(),
      name_contains: z.string().optional(),
      tag: z.string().optional(),
    })
    .strict()
    .refine((x) => Object.keys(x).length > 0)
    .transform(({ source, ...x }) => ({
      kind: "nodes",
      ...x,
      ...(source ? { source_alias: source } : {}),
    })),
]);
const source = z
  .object({
    ref: z.uuid(),
    required: z.boolean(),
    select: z.unknown(),
    rename: z.unknown().optional(),
  })
  .strict();
const group = z
  .object({
    id: z.string(),
    name: z.string(),
    ...groupOptions,
    on_empty: z.string().optional(),
    members: z.array(member).min(1).max(1000),
  })
  .strict();

const groupSchema = group.pipe(customRoutingSchema.shape.groups.element);
// No endpoint data, uploaded code or client configuration crosses this boundary.
export function parseSubscriptionYaml(
  text: string,
  structured: boolean,
): Result {
  const counter = new LineCounter();
  const at = (offset = 0) => counter.linePos(offset).line || 1;
  const bad = (error: Problem, line = 1) => ({ error, line }) as const;
  if (text.length > 1024 * 1024) return bad("limit");
  try {
    const doc = parseDocument(text, {
      lineCounter: counter,
      resolveKnownTags: false,
      logLevel: "silent",
    });
    const err = doc.errors[0] ?? doc.warnings[0];
    if (err) return bad("yaml", at(err.pos[0]));
    const root = doc.contents;
    if (!isMap(root)) return bad("structure");
    const line = (...path: (string | number)[]) => {
      for (; path.length; path.pop()) {
        const item = doc.getIn(path, true);
        if (
          item &&
          typeof item === "object" &&
          "range" in item &&
          Array.isArray(item.range)
        )
          return at(item.range[0]);
      }
      return 1;
    };
    const rules = root.get("rules", true);
    let issue: Result | undefined;
    visit(doc, {
      Node(_key, n, path) {
        if (
          (isMap(n) &&
            n.items.some(
              (p) => !isScalar(p.key) || typeof p.key.value !== "string",
            )) ||
          isAlias(n) ||
          n.anchor ||
          n.tag ||
          path.length > 24
        ) {
          issue = bad("yaml", at(n.range?.[0]));
          return visit.BREAK;
        }
        if (
          (n.comment || n.commentBefore) &&
          !(structured && (n === rules || path.some((p) => p === rules)))
        ) {
          issue = bad("annotation", at(n.range?.[0]));
          return visit.BREAK;
        }
      },
    });
    if (issue) return issue;
    if (doc.commentBefore || (!structured && doc.comment))
      return bad("annotation");
    for (const p of root.items) {
      if (
        !isScalar(p.key) ||
        !(
          p.key.value === "sources" ||
          p.key.value === "dns" ||
          (structured && (p.key.value === "groups" || p.key.value === "rules"))
        )
      )
        return bad("unknown", isScalar(p.key) ? at(p.key.range?.[0]) : 1);
    }
    const dns = clientDnsSchema
      .optional()
      .safeParse(root.get("dns", true)?.toJSON());
    if (!dns.success) return bad("dns", line("dns"));
    const settings = dns.data ? { dns: dns.data } : {};
    const sources = root.get("sources", true);
    if (!isMap(sources)) return bad("input", line("sources"));
    const entries: {
      source_id: string;
      required: boolean;
      selector: unknown;
      source_alias?: string;
      output_aliases?: unknown;
    }[] = [];
    const keys: string[] = [];
    for (const p of sources.items) {
      if (!isScalar(p.key) || typeof p.key.value !== "string")
        return bad("input", line("sources"));
      const key = p.key.value;
      if (!isMap(p.value)) return bad("input", at(p.key.range?.[0]));
      const parsed = source.safeParse(p.value.toJSON());
      const anonymous = /^@[1-9]\d*$/.test(key);
      if (
        !parsed.success ||
        (!anonymous && !sourceAliasSchema.safeParse(key).success)
      )
        return bad("input", at(p.key.range?.[0]));
      const { ref, required, select, rename } = parsed.data;
      if (entries.some((e) => e.source_id === ref))
        return bad("input", at(p.key.range?.[0]));
      keys.push(key);
      entries.push({
        source_id: ref,
        ...(!anonymous ? { source_alias: key } : {}),
        required,
        selector: select === "all" ? { mode: "all" } : select,
        ...(rename !== undefined ? { output_aliases: rename } : {}),
      });
    }
    const inputs = outputInputsSchema.safeParse(entries);
    if (!inputs.success)
      return bad(
        "input",
        line("sources", keys[Number(inputs.error.issues[0]?.path[0])] ?? ""),
      );
    if (!structured) return { draft: { ...settings, inputs: inputs.data } };
    const list = root.get("groups", true);
    if (!isSeq(list) || list.items.length > 100)
      return bad("group", line("groups"));
    const groups: Plan["groups"] = [];
    const indices = new Map<string, number>();
    for (const [i, item] of list.items.entries()) {
      if (!isMap(item)) return bad("group", line("groups", i));
      const g = groupSchema.safeParse(item.toJSON());
      if (!g.success)
        return bad(
          "group",
          line(
            "groups",
            i,
            ...g.error.issues[0].path.filter(
              (x): x is number | string => typeof x !== "symbol",
            ),
          ),
        );
      if (indices.has(g.data.id) || groups.some((x) => x.name === g.data.name))
        return bad("group", line("groups", i));
      indices.set(g.data.id, i);
      groups.push(g.data);
    }
    if (!groups.length) return bad("group", line("groups"));
    const bindings = inputs.data;
    const bound = (ref: string) =>
      bindings.some((x) => x.source_id === ref.split(":")[0]);
    const done = new Set<number>(),
      active = new Set<number>();
    function check(i: number): Result | undefined {
      if (done.has(i)) return;
      active.add(i);
      for (const [j, m] of groups[i].members.entries()) {
        const pos = () => line("groups", i, "members", j);
        if (m.kind === "group") {
          const idx = indices.get(m.id);
          if (idx === undefined) return bad("binding", pos());
          if (active.has(idx)) return bad("cycle", pos());
          const nested = check(idx);
          if (nested) return nested;
        }
        if (
          (m.kind === "node" && !bound(m.ref)) ||
          (m.kind === "nodes" &&
            !bindings.some(
              (x) =>
                (!m.source_id || x.source_id === m.source_id) &&
                (!m.source_alias || x.source_alias === m.source_alias),
            ))
        )
          return bad("binding", pos());
      }
      active.delete(i);
      done.add(i);
    }
    for (const i of indices.values()) {
      const problem = check(i);
      if (problem) return problem;
    }
    if (!isSeq(rules)) return bad("structure", line("rules"));
    const result = parseRuleList(
      rules,
      groups,
      undefined,
      at,
      [],
      [doc.comment],
    );
    if ("error" in result) return result;
    for (const [i, r] of result.rules.entries())
      if (r.policy.kind === "node" && !bound(r.policy.ref))
        return bad("binding", line("rules", i));
    return {
      draft: {
        ...settings,
        inputs: inputs.data,
        plan: { groups, rules: result.rules },
      },
    };
  } catch {
    return bad("yaml");
  }
}

// DNS-only editing uses the same schema and alias protections as a subscription.
export function dnsYaml(dns: ClientDns) {
  return stringify({ dns }, { lineWidth: 0, aliasDuplicateObjects: false });
}
export function parseDnsYaml(text: string) {
  if (text.length > 65536) return { error: "dns_limit" } as const;
  try {
    const doc = parseDocument(text, {
      resolveKnownTags: false,
      logLevel: "silent",
    });
    if (
      doc.errors.length ||
      doc.warnings.length ||
      !isMap(doc.contents) ||
      doc.contents.items.length !== 1 ||
      !doc.has("dns")
    )
      return { error: "dns_yaml" } as const;
    visit(doc, {
      Node(_k, n, path) {
        if (isAlias(n) || n.anchor || n.tag || path.length > 12)
          throw Error("bad YAML");
      },
    });
    const raw = doc.toJS({ maxAliasCount: 0 }).dns;
    const result = clientDnsSchema.safeParse(raw);
    if (result.success) return { dns: result.data };
    const first = result.error.issues[0];
    const issue =
      first.code === "invalid_union" ? first.errors.at(-1)?.[0] : first;
    return {
      error: issue?.message.startsWith("dns_") ? issue.message : "dns_yaml",
      path: issue?.path?.join("."),
    };
  } catch {
    return { error: "dns_yaml" } as const;
  }
}

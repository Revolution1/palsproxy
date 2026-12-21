// This runs on the user's device. Never pass a raw profile to a recipe API.
import {
  z,
  recipeSettingsSchema,
  groupOptions,
  groupTestUrl,
  recipeTemplateSchema,
  type CustomRouting,
  type StructuredPlan,
} from "@palsproxy/contracts";
import { parseTemplateSource } from "./template-source.ts";
import { parseRuleYaml } from "./rule-yaml.ts";

export type ImportMode = "all" | "groups" | "rules";
type Group = CustomRouting["groups"][number];
type Member = Group["members"][number];
const name = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^,\u0000-\u001f\u007f]+$/);
const names = z.array(name).max(1000);
const group = z
  .object({
    name,
    ...groupOptions,
    proxies: names.optional(),
    use: names.optional(),
    url: z.string().optional(),
    "include-all": z.boolean().optional(),
  })
  .strict();
const types = [
  "yaml",
  "size",
  "group",
  "duplicate",
  "cycle",
  "rule",
  "match",
  "outlet",
  "settings",
  "remote",
  "limit",
  "empty",
] as const;
export class ClashImportError extends Error {
  code: (typeof types)[number];
  index?: number;
  constructor(code: (typeof types)[number], index?: number) {
    super(code);
    this.code = code;
    this.index = index;
  }
}
function fail(code: ClashImportError["code"], index?: number): never {
  throw new ClashImportError(code, index);
}
export const maxProfileBytes = 1024 * 1024;
const builtins = new Set(["DIRECT", "REJECT"]);
const baseKeys = Object.keys(recipeSettingsSchema.shape);
const recognized = new Set([
  ...baseKeys,
  "proxies",
  "proxy-groups",
  "proxy-providers",
  "rules",
  "rule-providers",
]);

// Keep IDs stable across reordered imports, without using the order as identity.
async function groupId(value: string) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return (
    "g_" +
    Array.from(new Uint8Array(hash, 0, 12), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("")
  );
}
export function groupIssue(plan: StructuredPlan) {
  const groups = new Map(plan.groups.map((g) => [g.id, g]));
  if (
    groups.size !== plan.groups.length ||
    new Set(plan.groups.map((g) => g.name.trim())).size !== groups.size
  )
    return "duplicate";
  const visiting = new Set<string>(),
    visited = new Set<string>();
  function visit(id: string): "cycle" | "outlet" | undefined {
    if (visited.has(id)) return;
    if (visiting.has(id)) return "cycle";
    const g = groups.get(id);
    if (!g) return "outlet";
    visiting.add(id);
    for (const m of g.members)
      if (m.kind === "group") {
        const issue = visit(m.id);
        if (issue) return issue;
      }
    visiting.delete(id);
    visited.add(id);
  }
  for (const g of groups.values()) {
    const issue = visit(g.id);
    if (issue) return issue;
  }
  if (
    plan.rules.some(
      (r) => r.policy.kind === "group" && !groups.has(r.policy.id),
    )
  )
    return "outlet";
}

export async function importClashTemplate(
  source: string,
  mode: ImportMode = "all",
) {
  if (new TextEncoder().encode(source).byteLength > maxProfileBytes)
    fail("size");
  let raw: Record<string, unknown>;
  try {
    raw = parseTemplateSource({ source, format: "yaml" }) as Record<
      string,
      unknown
    >;
  } catch {
    fail("yaml");
  }
  const settings = recipeSettingsSchema.safeParse(
    mode === "all"
      ? Object.fromEntries(
          baseKeys.filter((k) => Object.hasOwn(raw, k)).map((k) => [k, raw[k]]),
        )
      : {},
  );
  if (!settings.success) fail("settings");
  const groups: Group[] = [];
  const slots = new Map<string, string>();
  const ids = new Map<string, string>();
  // Derive anonymous binding keys locally. Re-importing a rules edit keeps the same slots.
  const slot = (kind: "node" | "source", key: string): Member => {
    const identity = kind + ":" + key;
    if (!slots.has(identity)) {
      if (slots.size >= 1000) fail("limit");
      slots.set(identity, "pick_" + kind + "_" + (slots.size + 1) + "_");
    }
    return { kind: "nodes", source_alias: identity };
  };
  let probeDefaults = false;
  const proxyNames = new Set<string>();
  if (Array.isArray(raw.proxies))
    for (const p of raw.proxies) {
      if (p && typeof p.name === "string") proxyNames.add(p.name.trim());
    }
  if (mode !== "rules") {
    const list = raw["proxy-groups"];
    if (!Array.isArray(list) || !list.length) fail("group");
    if (list.length > 100) fail("limit");
    const proxies = z
      .array(z.object({ name }))
      .max(1000)
      .safeParse(raw.proxies ?? []);
    if (!proxies.success) fail("group");
    const reserved = new Set(builtins);
    for (const proxy of proxies.data) {
      if (reserved.has(proxy.name)) fail("duplicate");
      reserved.add(proxy.name);
    }
    const entries = list.map((g, i) => {
      const result = group.safeParse(g);
      if (!result.success) fail("group", i + 1);
      const value = result.data;
      if (reserved.has(value.name) || /^(group|node):/.test(value.name))
        fail("duplicate", i + 1);
      reserved.add(value.name);
      return value;
    });
    const keys = await Promise.all(entries.map((e) => groupId(e.name)));
    entries.forEach((e, i) => ids.set(e.name, keys[i]));
    for (const [i, e] of entries.entries()) {
      const members: Member[] = [];
      const url = groupTestUrl.safeParse(e.url);
      if (e.url !== undefined && !url.success) probeDefaults = true;
      for (const n of e.proxies ?? []) {
        const id = ids.get(n);
        if (id) members.push({ kind: "group", id });
        else if (n === "DIRECT" || n === "REJECT")
          members.push({ kind: "builtin", name: n });
        else {
          if (raw.proxies !== undefined && !reserved.has(n))
            fail("outlet", i + 1);
          members.push(slot("node", n));
        }
      }
      for (const n of e.use ?? []) members.push(slot("source", n));
      if (e["include-all"]) members.push({ kind: "nodes" });
      if (!members.length) fail("empty", i + 1);
      const { type, interval, tolerance, timeout, strategy, lazy } = e;
      groups.push({
        id: keys[i], type, name: e.name, members,
        ...(type !== "select" && { interval, timeout, lazy, ...(url.success && { url: url.data }) }),
        ...(type === "url-test" && { tolerance }),
        ...(type === "load-balance" && { strategy }),
      });
    }
  }
  let rules: StructuredPlan["rules"] = [];
  if (mode !== "groups") {
    const lines = raw.rules;
    if (!Array.isArray(lines) || !lines.length) fail("rule");
    if (lines.length > 2000) fail("limit");
    const proxyOutlets = new Map<string, string>();
    const text = lines.map((line, i) => {
      if (typeof line !== "string") fail("rule", i + 1);
      const parts = line.split(",").map((s) => s.trim());
      if (parts[0] === "RULE-SET") fail("remote", i + 1);
      if (parts.length !== (parts[0] === "MATCH" ? 2 : 3)) fail("rule", i + 1);
      const outlet = parts.at(-1)!;
      if (proxyNames.has(outlet) && !builtins.has(outlet)) {
        // A rule may target a proxy directly. Hide its label behind a single-node group.
        let label = proxyOutlets.get(outlet);
        if (!label) {
          let index = groups.length + 1;
          while (ids.has("Node " + index)) index++;
          label = "Node " + index;
          proxyOutlets.set(outlet, label);
          const id = "node_" + index;
          ids.set(label, id);
          groups.push({
            id,
            name: label,
            type: "select",
            members: [slot("node", outlet)],
          });
        }
        parts[parts.length - 1] = label;
      } else if (
        mode === "rules" &&
        !ids.has(outlet) &&
        !builtins.has(outlet)
      ) {
        if (!name.safeParse(outlet).success || /^(group|node):/.test(outlet))
          fail("outlet", i + 1);
        // Each foreign policy needs a new binding or an explicit local mapping.
        const id = "outlet_" + ids.size;
        ids.set(outlet, id);
        groups.push({
          name: outlet,
          type: "select",
          id,
          members: [slot("source", outlet)],
        });
      }
      if (groups.length > 100) fail("limit");
      return "- " + JSON.stringify(parts.join(","));
    });
    if (groups.length > 100) fail("limit");
    const result = parseRuleYaml(text.join("\n"), groups, new Set());
    if ("error" in result)
      fail(
        result.error === "outlet" || result.error === "match"
          ? result.error
          : "rule",
        result.line,
      );
    rules = result.rules;
  }
  await Promise.all(
    [...slots].map(async ([identity, prefix]) => {
      slots.set(identity, prefix + (await groupId(identity)).slice(-12));
    }),
  );
  for (const g of groups)
    for (const m of g.members) {
      if (m.kind === "nodes" && m.source_alias)
        m.source_alias = slots.get(m.source_alias)!;
    }
  if (!groups.some((g) => g.members.some((m) => m.kind === "nodes")))
    fail("empty");
  const plan = { groups, rules };
  const problem = groupIssue(plan);
  if (problem) fail(problem);
  if (
    mode !== "rules" &&
    !recipeTemplateSchema.shape.groups.safeParse(groups).success
  )
    fail("limit");

  return {
    plan,
    base: settings.data,
    mode,
    slots: slots.size,
    probeDefaults,
    ignored: Object.keys(raw).filter((k) => !recognized.has(k)).length,
    providers: Object.hasOwn(raw, "rule-providers"),
  };
}

export type ClashImport = Awaited<ReturnType<typeof importClashTemplate>>;

export function importedTemplate(result: ClashImport, finalId?: string) {
  const { groups, rules } = result.plan;
  if (result.mode === "groups" && !groups.some((g) => g.id === finalId))
    fail("outlet");
  return recipeTemplateSchema.parse({
    schema_version: 1,
    base: result.base,
    groups,
    rules:
      result.mode === "groups"
        ? [{ type: "MATCH", policy: { kind: "group", id: finalId } }]
        : rules,
  });
}

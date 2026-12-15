import type { SourceRenameRule, Source } from "@palsproxy/contracts";

export type RenameRow = Pick<Source["nodes"][number], "name" | "protocol">;
export type RenameJob = { rows: RenameRow[]; rules: SourceRenameRule[] };
export type RenameResult =
  string[] | "invalidRegex" | "invalidName" | "timeout" | "unavailable";

// A connection can be replaced during import. Identify a checked subset by its
// original display labels, distinguishing repeated labels within one protocol.
export function numberedRows(rows: RenameRow[]) {
  const counts = new Map<string, number>();
  return rows.map(({ name, protocol }) => {
    const key = protocol + ":" + name;
    const occurrence = counts.get(key) ?? 0;
    counts.set(key, occurrence + 1);
    return { name, protocol, occurrence };
  });
}

export function applyRenameRules({ rows, rules }: RenameJob): RenameResult {
  let current = rows;
  for (const rule of rules) {
    const pattern =
      rule.regex && rule.find ? new RegExp(rule.find, "gu") : null;
    const query = rule.query?.toLowerCase();
    current = numberedRows(current).map(({ name, protocol, occurrence }) => {
      if (
        (rule.protocol && rule.protocol !== protocol) ||
        (query && !name.toLowerCase().includes(query)) ||
        (rule.only &&
          !rule.only.some(
            (r) =>
              r.name === name &&
              r.protocol === protocol &&
              r.occurrence === occurrence,
          ))
      )
        return { name, protocol };
      const changed = pattern
        ? name.replace(pattern, rule.replacement)
        : rule.find
          ? name.replaceAll(rule.find, () => rule.replacement)
          : name;
      return { name: (rule.prefix + changed + rule.suffix).trim(), protocol };
    });
    // Never feed an expanding replacement to another pattern.
    if (rules.length > 1 && current.some((n) => !n.name || n.name.length > 80))
      return "invalidName";
  }
  return current.map((n) => n.name);
}

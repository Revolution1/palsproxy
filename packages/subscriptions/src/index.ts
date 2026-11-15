/** Pure source binding validation; this is not an authorization check. */
export function validateSourceAliases(aliases: readonly string[]): void {
  const seen = new Set<string>();
  for (const alias of aliases) {
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(alias)) throw new Error(`Invalid source alias: ${alias}`);
    if (seen.has(alias)) throw new Error(`Duplicate source alias: ${alias}`);
    seen.add(alias);
  }
}

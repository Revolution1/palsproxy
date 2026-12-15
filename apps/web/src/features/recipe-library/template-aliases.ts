import { recipeTemplateSchema } from "@palsproxy/contracts";

export function templateAliases(template: unknown): string[] {
  if (template === undefined) return [];
  const parsed = recipeTemplateSchema.safeParse(template);
  if (!parsed.success) return [];
  const aliases = new Set<string>();
  for (const group of parsed.data.groups)
    for (const member of group.members)
      if (member.kind === "nodes" && member.source_alias)
        aliases.add(member.source_alias);
  return [...aliases];
}

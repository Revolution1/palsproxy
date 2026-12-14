import { parseDocument, stringify } from "yaml";

export function parseTemplateSource({
  source,
  format,
}: {
  source: string;
  format: "json" | "yaml";
}): unknown {
  if (format === "json") return JSON.parse(source);
  const doc = parseDocument(source, {
    logLevel: "error",
    resolveKnownTags: false,
  });
  if (doc.errors.length || doc.warnings.length)
    throw new Error("invalid_recipe_template");
  const value = doc.toJS({ maxAliasCount: 0 });
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("invalid_recipe_template");
  return value;
}

export function templateYamlView(source: string) {
  return stringify(JSON.parse(source), { lineWidth: 0 });
}

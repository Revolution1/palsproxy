import { constants } from "node:fs";
import { open } from "node:fs/promises";
import {
  z,
  sourceAliasSchema,
  sourceProtocolSchema,
  recipeParameterValuesSchema,
  recipeParameterDefinitionsSchema,
  resolveRecipeParameters,
} from "@palsproxy/contracts";
import { RecipeError, type RecipeInputNode } from "../src/recipe.ts";
const fixtureSchema = z
  .object({
    sdkVersion: z.literal("1"),
    target: z.literal("clash-meta"),
    parameterDefinitions: recipeParameterDefinitionsSchema.optional(),
    params: recipeParameterValuesSchema.optional(),
    nodes: z
      .array(
        z
          .object({
            ref: z.string().refine((value) => {
              const parts = value.split(":");
              return (
                parts.length === 2 &&
                parts.every((part) => z.uuid().safeParse(part).success)
              );
            }),
            source_alias: sourceAliasSchema.optional(),
            name: z.string().min(1).max(80),
            protocol: sourceProtocolSchema,
          })
          .strict(),
      )
      .min(1)
      .max(1000),
  })
  .strict()
  .superRefine((value, ctx) => {
    const sources = new Map<string, string | undefined>();
    const aliases = new Map<string, string>();
    for (const [index, node] of value.nodes.entries()) {
      const source = node.ref.split(":")[0].toLowerCase();
      if (
        (sources.has(source) && sources.get(source) !== node.source_alias) ||
        (node.source_alias !== undefined &&
          aliases.has(node.source_alias) &&
          aliases.get(node.source_alias) !== source)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["nodes", index, "source_alias"],
          message: "inconsistent_source_alias",
        });
      }
      sources.set(source, node.source_alias);
      if (node.source_alias !== undefined)
        aliases.set(node.source_alias, source);
    }
  });
export async function readLocalText(path: string, limit: number) {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > limit)
      throw new RecipeError("local_input_too_large");
    const buffer = Buffer.alloc(limit + 1);
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await file.read(
        buffer,
        size,
        buffer.length - size,
        null,
      );
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > limit) throw new RecipeError("local_input_too_large");
    return new TextDecoder("utf-8", { fatal: true }).decode(
      buffer.subarray(0, size),
    );
  } finally {
    await file.close();
  }
}
export function localContextNodes(
  raw: unknown,
  allowParameters = false,
): RecipeInputNode[] {
  const parsed = fixtureSchema.safeParse(raw);
  if (!parsed.success) throw new RecipeError("invalid_local_context");
  if (
    !allowParameters &&
    (parsed.data.params !== undefined ||
      parsed.data.parameterDefinitions !== undefined)
  )
    throw new RecipeError("invalid_local_context");
  const nodes: RecipeInputNode[] = parsed.data.nodes.map((item) => {
    const [source_id, node_id] = item.ref.toLowerCase().split(":");
    return {
      source_id,
      node_id,
      ...(item.source_alias ? { source_alias: item.source_alias } : {}),
      node: { name: item.name, protocol: item.protocol },
    };
  });

  return nodes;
}
export function localContextParameters(raw: unknown) {
  const parsed = fixtureSchema.safeParse(raw);
  if (!parsed.success) throw new RecipeError("invalid_local_context");
  if (
    parsed.data.params === undefined &&
    parsed.data.parameterDefinitions === undefined
  )
    return undefined;
  try {
    return resolveRecipeParameters(
      parsed.data.parameterDefinitions ?? {},
      parsed.data.params ?? {},
    );
  } catch {
    throw new RecipeError("invalid_recipe_parameters");
  }
}

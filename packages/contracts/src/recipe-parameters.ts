import { z } from "zod";

const parameterName = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_]{0,47}$/)
  .refine((name) => !["constructor", "prototype", "__proto__"].includes(name));
const choices = z
  .array(z.string().min(1).max(128))
  .max(32)
  .refine((values) => new Set(values).size === values.length);
const scalar = z.union([
  z.string().max(1024),
  z.number().finite().min(-1e9).max(1e9),
  z.boolean(),
  choices,
]);
// Validate keys before Zod copies records: reserved prototype keys must fail,
// not disappear during normalization.
const parameterRecord = z
  .unknown()
  .refine(
    (value) =>
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      Object.keys(value).length <= 32 &&
      Object.keys(value).every((name) => parameterName.safeParse(name).success),
  );
export const recipeParameterValuesSchema = parameterRecord.pipe(
  z.record(parameterName, scalar),
);
// Personal authors can supply plain text. Translated examples retain both
// languages when copied into a private version or shared with other members.
export function recipeTextSchema(text: z.ZodString) {
  return z.union([text, z.object({ "zh-CN": text, en: text }).strict()]);
}
const metadata = {
  group: z.string().trim().min(1).max(60).optional(),
  label: recipeTextSchema(z.string().trim().min(1).max(80)),
  description: recipeTextSchema(z.string().max(400)).optional(),
  required: z.boolean().default(false),
};
const stringDefinition = z
  .object({
    ...metadata,
    type: z.literal("string"),
    control: z.literal("region").optional(),
    minLength: z.number().int().min(0).max(1024).optional(),
    maxLength: z.number().int().min(0).max(1024).optional(),
    enum: z
      .array(z.string().max(1024))
      .min(1)
      .max(32)
      .refine((values) => new Set(values).size === values.length)
      .optional(),
    default: z.string().max(1024).optional(),
  })
  .strict();
const numberDefinition = z
  .object({
    ...metadata,
    type: z.literal("number"),
    integer: z.boolean().default(false),
    minimum: z.number().finite().min(-1e9).max(1e9).optional(),
    maximum: z.number().finite().min(-1e9).max(1e9).optional(),
    default: z.number().finite().min(-1e9).max(1e9).optional(),
  })
  .strict();
const booleanDefinition = z
  .object({
    ...metadata,
    type: z.literal("boolean"),
    default: z.boolean().optional(),
  })
  .strict();
const definition = z.discriminatedUnion("type", [
  z
    .object({
      ...metadata,
      type: z.literal("multiselect"),
      enum: choices.refine((items) => items.length > 0),
      default: choices.optional(),
    })
    .strict(),
  stringDefinition,
  numberDefinition,
  booleanDefinition,
]);
export type RecipeParameterDefinition = z.infer<typeof definition>;
export type RecipeParameters = z.infer<typeof recipeParameterValuesSchema>;

function valueSchema(
  field: RecipeParameterDefinition,
): z.ZodType<RecipeParameters[string]> {
  if (field.type === "multiselect")
    return choices.refine(
      (items) =>
        (!field.required || items.length > 0) &&
        items.every((item) => field.enum.includes(item)),
    );
  if (field.type === "boolean") return z.boolean();
  if (field.type === "number") {
    let schema = z
      .number()
      .finite()
      .min(field.minimum ?? -1e9)
      .max(field.maximum ?? 1e9);
    if (field.integer) schema = schema.int();
    return schema;
  }
  let schema = z
    .string()
    .min(field.minLength ?? 0)
    .max(field.maxLength ?? 1024);
  return field.enum
    ? schema.refine(
        (value) => field.enum!.includes(value),
        "invalid_parameter_choice",
      )
    : schema;
}
// Keep the raw key guard ahead of record normalization while exposing the
// actual definition types in the OpenAPI input schema.
export const recipeParameterDefinitionsSchema = z.preprocess((raw, ctx) => {
  if (!parameterRecord.safeParse(raw).success) {
    ctx.addIssue({ code: "custom", message: "invalid_parameter_definition" });
    return z.NEVER;
  }
  return raw;
}, z.record(parameterName, definition).meta({ maxProperties: 32 }))
  .superRefine((fields, context) => {
    for (const [name, field] of Object.entries(fields)) {
      const reversed =
        field.type === "string"
          ? (field.minLength ?? 0) > (field.maxLength ?? 1024)
          : field.type === "number" &&
            (field.minimum ?? -1e9) > (field.maximum ?? 1e9);
      if (
        reversed ||
        (field.type === "string" &&
          field.control === "region" &&
          (!field.enum ||
            field.enum.some((code) => !/^[A-Z]{2}$/.test(code)))) ||
        (field.default !== undefined &&
          !valueSchema(field).safeParse(field.default).success) ||
        (field.type === "string" &&
          field.enum?.some(
            (value) => !valueSchema(field).safeParse(value).success,
          ))
      )
        context.addIssue({
          code: "custom",
          path: [name],
          message: "invalid_parameter_definition",
        });
    }
  });
export class RecipeParameterError extends Error {
  readonly code:
    "invalid_recipe_parameter_definitions" | "invalid_recipe_parameters";
  constructor(code: RecipeParameterError["code"]) {
    super(code);
    this.code = code;
  }
}
/** No coercion, executable schema, remote references, or implicit extra fields. */
export function resolveRecipeParameters(
  rawDefinitions: unknown,
  rawValues: unknown = {},
): RecipeParameters {
  const parsed = recipeParameterDefinitionsSchema.safeParse(rawDefinitions);
  if (!parsed.success)
    throw new RecipeParameterError("invalid_recipe_parameter_definitions");
  const values = recipeParameterValuesSchema.safeParse(rawValues);
  if (!values.success)
    throw new RecipeParameterError("invalid_recipe_parameters");
  const shape: Record<string, z.ZodType> = Object.create(null);
  for (const [name, field] of Object.entries(parsed.data)) {
    let schema: z.ZodType = valueSchema(field);
    if (field.default !== undefined) schema = schema.default(field.default);
    else if (!field.required) schema = schema.optional();
    shape[name] = schema;
  }
  const result = z.object(shape).strict().safeParse(values.data);
  if (!result.success)
    throw new RecipeParameterError("invalid_recipe_parameters");
  return Object.fromEntries(
    Object.entries(result.data).filter(([, value]) => value !== undefined),
  ) as RecipeParameters;
}

import test from "node:test";
import assert from "node:assert/strict";
import {
  recipeParameterDefinitionsSchema,
  resolveRecipeParameters,
  z,
} from "@palsproxy/contracts";

test("versioned parameter definitions validate defaults and typed values without coercion or mutation", () => {
  const definitions = {
    region: {
      type: "string",
      label: "Region",
      enum: ["JP", "US"],
      default: "JP",
    },
    limit: {
      type: "number",
      label: "Limit",
      minimum: 1,
      maximum: 10,
      integer: true,
      required: true,
    },
    enabled: { type: "boolean", label: "Enabled", default: false },
    prefix: { type: "string", label: "Prefix", minLength: 0, maxLength: 10 },
  };
  const copy = structuredClone(definitions);
  const values = { limit: 2, prefix: "" };
  assert.deepEqual(resolveRecipeParameters(definitions, values), {
    region: "JP",
    limit: 2,
    enabled: false,
    prefix: "",
  });
  assert.deepEqual(definitions, copy);
  assert.deepEqual(values, { limit: 2, prefix: "" });
  for (const invalid of [
    {},
    { limit: "2" },
    { limit: 0 },
    { limit: 2.5 },
    { limit: 11 },
    { limit: 2, region: "XX" },
    { limit: 2, enabled: "false" },
    { limit: 2, extra: "ignored?" },
  ])
    assert.throws(() => resolveRecipeParameters(definitions, invalid), {
      code: "invalid_recipe_parameters",
    });
  assert.deepEqual(resolveRecipeParameters({}, {}), {});
});

test("parameter schema rejects contradictory or executable definitions, unsafe names and invalid defaults", () => {
  assert.doesNotThrow(() => z.toJSONSchema(recipeParameterDefinitionsSchema));
  for (const field of [
    { type: "number", label: "N", minimum: 5, maximum: 1 },
    { type: "number", label: "N", minimum: 1, default: 0 },
    { type: "number", label: "N", integer: true, default: 1.5 },
    { type: "string", label: "S", minLength: 3, maxLength: 1 },
    { type: "string", label: "S", enum: ["a", "a"] },
    { type: "string", label: "S", enum: ["a"], default: "b" },
    { type: "string", label: "S", maxLength: 1, enum: ["long"] },
    { type: "string", label: "S", pattern: ".*" },
    { type: "object", label: "Nested" },
    { type: "string", label: "Remote", $ref: "https://example.invalid" },
  ])
    assert.equal(
      recipeParameterDefinitionsSchema.safeParse({ field }).success,
      false,
    );
  for (const name of [
    "__proto__",
    "constructor",
    "prototype",
    "a.b",
    "with space",
  ])
    assert.equal(
      recipeParameterDefinitionsSchema.safeParse({
        [name]: { type: "boolean", label: "Unsafe" },
      }).success,
      false,
    );
  assert.throws(
    () => resolveRecipeParameters({}, { secret: "synthetic-private-value" }),
    (error: Error) => !error.message.includes("synthetic-private-value"),
  );
  assert.throws(() =>
    resolveRecipeParameters(
      { field: { type: "number", label: "N" } },
      { field: Infinity },
    ),
  );
  assert.throws(() =>
    resolveRecipeParameters(
      { field: { type: "number", label: "N" } },
      { field: NaN },
    ),
  );
  assert.equal(
    recipeParameterDefinitionsSchema.safeParse(
      Object.fromEntries(
        Array.from({ length: 33 }, (_, i) => [
          "p" + i,
          { type: "boolean", label: "P" },
        ]),
      ),
    ).success,
    false,
  );
});

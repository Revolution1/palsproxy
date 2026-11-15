import test from "node:test";
import { recipePreviewContract } from "./fixtures/recipe-preview-contract.ts";
test("D1 recipe preview shared contract", { timeout: 120000 }, (t) =>
  recipePreviewContract(t, "d1"),
);

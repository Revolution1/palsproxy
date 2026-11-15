import test from "node:test";
import { recipeServiceContract } from "./fixtures/recipe-service-contract.ts";
test("D1 asset versions, subscription binding and atomic permission", (t) =>
  recipeServiceContract(t, "d1"));

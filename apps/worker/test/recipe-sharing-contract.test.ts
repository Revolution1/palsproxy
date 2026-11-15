import test from "node:test";
import { recipeSharingContract } from "./fixtures/recipe-sharing-contract.ts";
test("D1 asset sharing and copy withdrawal", (t) =>
  recipeSharingContract(t, "d1"));

import test from "node:test";
import { sourceServiceContract } from "./fixtures/source-service-contract.ts";
test("D1 shared manual and URL source lifecycle", (t) =>
  sourceServiceContract(t, "d1"));

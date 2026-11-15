import test from "node:test";
import { distributionServiceContract } from "./fixtures/distribution-service-contract.ts";
test("D1 shared distribution policy and merge contract", (t) =>
  distributionServiceContract(t, "d1"));

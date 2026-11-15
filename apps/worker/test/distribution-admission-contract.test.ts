import test from "node:test";
import { distributionAdmissionContract } from "./fixtures/distribution-admission-contract.ts";
test("D1 shared account admission and final credential checks", (t) =>
  distributionAdmissionContract(t, "d1"));

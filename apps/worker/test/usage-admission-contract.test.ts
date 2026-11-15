import test from "node:test";
import { usageAdmissionContract } from "./fixtures/usage-admission-contract.ts";
test("D1 admission preserves current limits and UTC daily buckets", (t) =>
  usageAdmissionContract(t, "d1"));

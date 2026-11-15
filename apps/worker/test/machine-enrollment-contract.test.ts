import test from "node:test";
import { machineEnrollmentContract } from "./fixtures/machine-enrollment-contract.ts";
test("D1 machine enrollment contract", { timeout: 120000 }, (t) =>
  machineEnrollmentContract(t, "d1"),
);

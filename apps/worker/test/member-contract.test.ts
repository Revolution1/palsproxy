import test from "node:test";
import { memberContract } from "./fixtures/member-contract.ts";
test("D1 managed member lifecycle uses shared service", (t) =>
  memberContract(t, "d1"));

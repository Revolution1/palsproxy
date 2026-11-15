import test from "node:test";
import { memberDirectoryContract } from "./fixtures/member-directory-contract.ts";
test("D1 public directory privacy and current sharing authorization", (t) =>
  memberDirectoryContract(t, "d1"));

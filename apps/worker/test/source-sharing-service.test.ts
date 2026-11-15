import test from "node:test";
import { sourceSharingContract } from "./fixtures/source-sharing-contract.ts";
test("D1 sharing preview, atomic save and current permissions", (t) =>
  sourceSharingContract(t, "d1"));

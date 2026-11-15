import test from "node:test";
import { nodeHTTPContract } from "./fixtures/node-http-contract.ts";
test("D1 public node, Agent and DNS lifecycle", { timeout: 180000 }, (t) =>
  nodeHTTPContract(t, "d1"),
);

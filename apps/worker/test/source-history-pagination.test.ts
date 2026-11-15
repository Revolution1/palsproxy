import test from "node:test";
import { sourceHistoryPaginationContract } from "./fixtures/source-history-pagination-contract.ts";
test("D1 source history same-time pagination and current Key permission", (t) =>
  sourceHistoryPaginationContract(t, "d1"));

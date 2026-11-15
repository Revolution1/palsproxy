import test from "node:test";
import { groupCatalogContract } from "./fixtures/group-catalog-contract.ts";
test("D1 group catalog uses the shared service and idempotent creation", (t) =>
  groupCatalogContract(t, "d1"));

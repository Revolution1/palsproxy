import test from "node:test";
import { accessMigrationContract } from "./fixtures/access-migration-contract.ts";
test("D1 upgrades v0.1.1 subscriptions without rotating download links", (t) =>
  accessMigrationContract(t, "d1"));

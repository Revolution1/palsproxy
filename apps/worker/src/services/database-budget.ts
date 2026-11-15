import { databaseBudgetSchema } from "@palsproxy/contracts";
import { readDatabaseBudget } from "../database/budget.ts";
import type { Bindings } from "../types.ts";
import { requireManager, type Principal } from "./principal.ts";
export class DatabaseBudgetService {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async read(principal: Principal) {
    requireManager(principal);
    return databaseBudgetSchema.parse(await readDatabaseBudget(this.env));
  }
}

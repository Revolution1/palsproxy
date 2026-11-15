import { PgAdminSummary } from "../repositories/postgres/admin-summary.ts";
import { AdminOverviewRepository } from "../repositories/admin-overview.ts";
import { requireManager, type Principal } from "./principal.ts";

import type { Bindings } from "../types.ts";
export class AdminOverviewService {
  private env: Bindings;
  private p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  read() {
    requireManager(this.p);
    const observedAt = Date.now();
    return (this.env.DATABASE_PROVIDER === "postgres" ? new PgAdminSummary(this.env) : new AdminOverviewRepository(this.env.DB)).overview(
      this.p,
      Math.floor(observedAt / 1000),
      observedAt,
    );
  }
}

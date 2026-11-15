import type { z, siteInputSchema } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { siteStore } from "../repositories/governance.ts";
import { requireManager, type Principal } from "./principal.ts";
import { AppError } from "./errors.ts";
export class SiteService {
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  async site() {
    requireManager(this.p);
    const row = await siteStore(this.env).managedSite(this.p);
    if (!row) throw new AppError("not_found", 404, "实例尚未初始化。");
    return row;
  }
  updateSite(
    revision: number,
    input: string | z.infer<typeof siteInputSchema>,
  ) {
    requireManager(this.p);
    return siteStore(this.env).updateSite(
      this.p,
      revision,
      typeof input === "string" ? { site_name: input } : input,
    );
  }
}

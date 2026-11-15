import { PgAdminSummary } from "../repositories/postgres/admin-summary.ts";
import type { UsagePolicyInput } from "@palsproxy/contracts";
import { UsagePolicyRepository } from "../repositories/usage-policy.ts";
import type { Principal } from "./principal.ts";
import type { Bindings } from "../types.ts";
export class UsagePolicyService {
  readonly repo:Pick<UsagePolicyRepository,"read"|"update">;
  readonly p:Principal;
  constructor(env:Bindings,p:Principal){this.repo=env.DATABASE_PROVIDER === "postgres" ? new PgAdminSummary(env) : new UsagePolicyRepository(env.DB);this.p=p;}
  read(){return this.repo.read(this.p);}
  async update(revision:number,input:UsagePolicyInput){await this.repo.update(this.p,revision,input);return {ok:true as const};}
}

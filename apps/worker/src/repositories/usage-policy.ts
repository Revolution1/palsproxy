import { usagePolicyInputSchema, usagePolicySchema, type UsagePolicyInput } from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import { requireManager, type Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";

export class UsagePolicyRepository extends CircleRepository {
  async read(p:Principal){
    requireManager(p);
    try {
      const result=await this.db.batch([
        ...this.principalGuard(p),...this.credentialScopeGuard(p,"site:manage"),
        this.statement(`SELECT p.*,unixepoch() AS sampled_at,
          (SELECT bytes FROM usage_content_totals) AS used_content_bytes,
          (SELECT COUNT(*) FROM subscription_generation_state WHERE lease_until>unixepoch()) AS build_leases,
          (SELECT COUNT(*) FROM sources WHERE kind<>'managed' AND deleted_at IS NULL) AS sources,
          (SELECT COUNT(*) FROM subscriptions) AS subscriptions,
          COALESCE((SELECT MAX(n) FROM (SELECT COUNT(*) AS n FROM sources WHERE kind<>'managed' AND deleted_at IS NULL GROUP BY owner_id)),0) AS max_sources_per_member,
          COALESCE((SELECT MAX(n) FROM (SELECT COUNT(*) AS n FROM subscriptions GROUP BY owner_id)),0) AS max_subscriptions_per_member,
          ${['builds','fetches','scripts','requests'].map(metric=>`COALESCE((SELECT admitted FROM usage_daily WHERE day=CAST(unixepoch()/86400 AS INTEGER) AND metric='${metric}'),0) AS ${metric}`).join(',')}
          FROM usage_policy p WHERE p.id=1`),
      ]);
      const row=result.at(-1)!.results[0] as Record<string,number> | undefined;
      if(!row)throw new AppError("storage_unavailable",503,"用量策略尚未迁移。");
      const policy=Object.fromEntries(Object.keys(usagePolicyInputSchema.shape).map(key=>[key,row[key]]));
      return usagePolicySchema.parse({policy:{...policy,revision:row.revision},sampled_at:row.sampled_at,usage:{...Object.fromEntries(['builds','fetches','scripts','requests','build_leases','sources','subscriptions','max_sources_per_member','max_subscriptions_per_member'].map(key=>[key,row[key]])),content_bytes:row.used_content_bytes}});
    } catch(error){
      if(String(error).includes("CHECK constraint failed"))throw new AppError("forbidden",403,"用量策略权限已改变。");
      throw error;
    }
  }
  async update(p:Principal,revision:number,input:UsagePolicyInput){
    requireManager(p);
    const data=usagePolicyInputSchema.parse(input);
    const keys=Object.keys(usagePolicyInputSchema.shape) as (keyof UsagePolicyInput)[];
    await this.write(p,"site.usage_updated","instance",[
      ...this.credentialScopeGuard(p,"site:manage"),
      this.statement(`UPDATE usage_policy SET ${keys.map(key=>key+'=?').join(',')},revision=revision+1 WHERE id=1 AND revision=?`,...keys.map(key=>data[key]),revision),
      ...this.guard(),
    ]);
  }
}

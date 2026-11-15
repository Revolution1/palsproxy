import {adminOverviewSchema,usagePolicySchema,usagePolicyInputSchema,z,type UsagePolicyInput} from '@palsproxy/contracts';
import type {Bindings} from '../../types.ts';
import {requireManager,type Principal} from '../../services/principal.ts';
import {AppError} from '../../services/errors.ts';
export class PgAdminSummary {
 readonly env:Bindings;
 constructor(env:Bindings){this.env=env;}
 private async call<T>(action:'admin_overview'|'usage_policy_read'|'usage_policy_update',p:Principal,input:Record<string,unknown>,schema:z.ZodType<T>):Promise<T>{
  requireManager(p);const payload={...input,principal:p,audit_id:crypto.randomUUID()};let raw:unknown;
  if(this.env.PG_IDENTITY_RPC)raw=await this.env.PG_IDENTITY_RPC.call(action,payload,z.unknown(),p.request_id);
  else if(this.env.PG)raw=await this.env.PG.transaction(async tx=>(await tx.first<{result:unknown}>('SELECT admin_summary_v1($1,$2::jsonb) AS result',[action,JSON.stringify(payload)]))?.result);
  else throw new AppError('storage_unavailable',503,'数据库尚未配置。');
  const failure=z.object({error:z.enum(['forbidden','revision_conflict','invalid_input'])}).safeParse(raw);
  if(failure.success){const code=failure.data.error;throw new AppError(code,code==='forbidden'?403:code==='revision_conflict'?409:400,'管理状态或权限已改变。');}
  const result=z.object({data:schema}).safeParse(raw);if(!result.success)throw new AppError('database_operation_failed',503,'管理状态响应无效。');return result.data.data;
 }
 overview(p:Principal,_now:number,_observedAt?:number){return this.call('admin_overview',p,{},adminOverviewSchema);}
 read(p:Principal){return this.call('usage_policy_read',p,{},usagePolicySchema);}
 async update(p:Principal,revision:number,input:UsagePolicyInput){await this.call('usage_policy_update',p,{revision,input:usagePolicyInputSchema.parse(input)},z.null());}
}

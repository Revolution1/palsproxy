import { RefreshCw } from "lucide-react";
import {DatabaseBudgetStatus} from "./database-budget";
import {StorageRetentionSettings} from "./storage-retention";
import { useTranslation } from "react-i18next";
import { usagePolicySchema,usagePolicyInputSchema,okSchema,type UsagePolicyInput,type z } from "@palsproxy/contracts";
import { useCircleQuery,useCircleCommand } from "./hooks";
import { QueryView,Feedback } from "./common";
import { Heading } from "../../components/ui/common";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Button } from "../../components/ui/button";
import { HelpTip } from "../../components/help-tip";
import { RevisionConflict,FieldError } from "../../components/form-feedback";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { formatDate,formatNumber } from "../../i18n";
const groups:{name:string;fields:(keyof UsagePolicyInput)[]}[]=[
  {name:"resources",fields:["sources_per_member","subscriptions_per_member","refresh_minutes"]},
  {name:"execution",fields:["concurrent_builds","daily_builds","daily_fetches","daily_scripts","daily_requests"]},
  {name:"storage",fields:["content_bytes"]},
];
export function UsageSettings(){
  const {t}=useTranslation(),query=useCircleQuery("/admin/limits",usagePolicySchema);
  return <div className="space-y-6">
    <Heading title={t("usageSettings.title")} description={t("usageSettings.description")} action={<Button variant="outline" disabled={query.isFetching} onClick={()=>void query.refetch()}><RefreshCw aria-hidden />{t("usageSettings.refresh")}</Button>}/>
    <QueryView query={query} layout="form">{query.data&&<UsageEditor data={query.data}/>}</QueryView>
    <DatabaseBudgetStatus/>
    <StorageRetentionSettings/>
  </div>;
}
function UsageEditor({data}:{data:z.infer<typeof usagePolicySchema>}){
  const {t}=useTranslation(),{revision,...values}=data.policy;
  const state=useVersionedForm({values,revision,schema:usagePolicyInputSchema}),command=useCircleCommand(okSchema),draft=state.form.watch();
  const reduced=Object.keys(values).some(key=>draft[key as keyof UsagePolicyInput]<values[key as keyof UsagePolicyInput]);
  return <>
    <div className="flex flex-wrap justify-between gap-2 text-sm text-muted-foreground"><p>{t("usageSettings.day")}</p><p>{t("usageSettings.sampled",{time:formatDate(data.sampled_at)})}</p></div>
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
      {(["builds","fetches","scripts","requests"] as const).map(metric=><section key={metric} className="rounded-lg border bg-card p-4 space-y-2">
        <h2 className="text-sm! font-medium!">{t("usageSettings.metrics."+metric)}</h2>
        <p className="text-2xl! text-foreground! font-semibold tabular-nums break-words">{formatNumber(data.usage[metric])}<span className="text-sm font-normal text-muted-foreground"> / {formatNumber(data.policy[`daily_${metric}`])}</span></p>
      </section>)}
    </div>
    <aside className="rounded-lg border bg-muted/30 p-4 space-y-2 text-sm">
      <p>{t("usageSettings.current",{sources:formatNumber(data.usage.sources),subscriptions:formatNumber(data.usage.subscriptions),builds:formatNumber(data.usage.build_leases),bytes:formatNumber(data.usage.content_bytes)})}</p>
      <p>{t("usageSettings.observation")}</p>
    </aside>
    <form aria-label={t("usageSettings.title")} className="managed-form space-y-6" noValidate onSubmit={state.form.handleSubmit(async input=>{if(state.stale)return;try{await command.mutateAsync({path:"/admin/limits",method:"PATCH",revision:state.revision,input});state.accept(input);}catch(error){state.report(error);}})}>
      <RevisionConflict visible={state.stale} onReload={state.loadLatest} onKeep={state.keepDraft} disabled={command.isPending}/>
      {groups.map(group=><section className="panel space-y-5" key={group.name}>
        <h2 className="text-lg!">{t("usageSettings.groups."+group.name)}</h2>
        <fieldset disabled={command.isPending} className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {group.fields.map(field=><div className="space-y-2" key={field}>
            <div className="flex items-center gap-2"><Label className="m-0!" htmlFor={'usage-'+field}>{t("usageSettings.fields."+field)}</Label><HelpTip label={t("usageSettings.fields."+field)}>{t("usageSettings.notes."+field)}</HelpTip></div>
            {field==='content_bytes'?<Input id={'usage-'+field} aria-invalid={!!state.form.formState.errors[field]} aria-describedby={state.form.formState.errors[field] ? 'usage-'+field+'-error' : undefined} type="number" min={1} max={10240} step={1} value={Number.isFinite(draft.content_bytes)?draft.content_bytes/1048576:''} onChange={e=>state.form.setValue(field,e.target.value===''?NaN:Number(e.target.value)*1048576,{shouldDirty:true,shouldValidate:true})}/>:<Input id={'usage-'+field} aria-invalid={!!state.form.formState.errors[field]} aria-describedby={state.form.formState.errors[field] ? 'usage-'+field+'-error' : undefined} type="number" {...state.form.register(field,{valueAsNumber:true})}/>}
            <FieldError invalid={state.form.formState.errors[field]} id={'usage-'+field+'-error'}/>
          </div>)}
        </fieldset>
      </section>)}
      <aside className="rounded-lg border bg-muted/30 p-4 space-y-2 text-sm" role={reduced?'status':undefined}>
        <strong>{t(reduced?"usageSettings.reduced":"usageSettings.impactTitle")}</strong>
        <p>{t("usageSettings.impact")}</p><p>{t("usageSettings.recovery")}</p>
      </aside>
      <Feedback error={command.error} success={command.isSuccess&&!state.dirty}/>
      <div className="flex gap-2"><Button disabled={!state.dirty||state.stale||command.isPending}>{t("common.submit")}</Button><Button type="button" variant="outline" disabled={!state.dirty||command.isPending} onClick={state.loadLatest}>{t("siteSettings.cancel")}</Button></div>
    </form>
  </>;
}

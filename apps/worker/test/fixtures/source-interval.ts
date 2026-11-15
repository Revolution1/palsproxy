import type { Bindings } from "../../src/types.ts";
import { SourceService } from "../../src/services/sources.ts";
import type { circleFixture } from "./circle.ts";

/** Explicitly advance this isolated source's refresh window, without changing
 * credentials, task leases, the site policy, or the process clock. Domain tests
 * for later refreshes use this; interval/admission tests use the real entry point.
 */
export async function afterSourceInterval(env: Bindings, sourceId: string) {
  await env.DB!.prepare("UPDATE source_fetch_attempts SET attempted_at=MAX(0,unixepoch()-(SELECT refresh_minutes*60 FROM usage_policy WHERE id=1)-1) WHERE source_id=?").bind(sourceId).run();
}
export async function runSyncAfterInterval(...args: Parameters<typeof SourceService.runSyncJob>) {
  const row=await args[0].DB!.prepare("SELECT source_id FROM source_sync_jobs WHERE id=?").bind(args[1]).first<{source_id:string}>();
  if(row)await afterSourceInterval(args[0],row.source_id);
  return SourceService.runSyncJob(...args);
}
export async function requestAfterSourceInterval(f: Awaited<ReturnType<typeof circleFixture>>, ...args: Parameters<Awaited<ReturnType<typeof circleFixture>>['request']>) {
  const match=/^\/sources\/([^/]+)\/(refresh|upstream)$/.exec(args[0]);
  if(match)await afterSourceInterval(f.env,match[1]);
  return f.request(...args);
}
export async function refreshAfterInterval(service: SourceService,...args: Parameters<SourceService['refresh']>) {
  await afterSourceInterval(service.env,args[0]);
  return service.refresh(...args);
}

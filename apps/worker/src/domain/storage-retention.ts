export function retentionProtectedFrom(now: number, minimumDays: number) {
  return new Date(
    Math.min(
      now - minimumDays * 86400000,
      Date.parse(new Date(now).toISOString().slice(0, 7) + "-01T00:00:00.000Z"),
    ),
  ).toISOString();
}
export const retentionBatchSize = 32;
export const retentionLeaseMs = 60000;

export const retentionBudgetCeiling=(profile:string|undefined)=>profile==='paid'?10000000000:500000000;

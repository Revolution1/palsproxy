import type { Source } from "../../demo/store.ts";

export const currencies = ["CNY", "USD", "HKD", "EUR"] as const;
export type ResourceRecord = {
  monthlyCost?: number;
  currency: (typeof currencies)[number];
  monthlyTrafficGb?: number;
  trafficNote?: string;
};
export type RecordDraft = {
  monthlyCost: string;
  currency: string;
  monthlyTrafficGb: string;
  trafficNote: string;
};
export function recordDraft(record?: ResourceRecord): RecordDraft {
  return {
    monthlyCost: record?.monthlyCost?.toString() ?? "",
    currency: record?.currency ?? "CNY",
    monthlyTrafficGb: record?.monthlyTrafficGb?.toString() ?? "",
    trafficNote: record?.trafficNote ?? "",
  };
}
export function parseRecord(draft: RecordDraft): ResourceRecord | undefined {
  function optionalNumber(value: string, label: string) {
    if (!value.trim()) return undefined;
    if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim()))
      throw new Error(`${label}请填写非负数字，最多两位小数。`);
    const number = Number(value);
    if (!Number.isFinite(number) || number > 1_000_000_000)
      throw new Error(`${label}不能超过 1,000,000,000。`);
    return number;
  }
  const monthlyCost = optionalNumber(draft.monthlyCost, "月度成本");
  const monthlyTrafficGb = optionalNumber(draft.monthlyTrafficGb, "每月流量");
  if (!currencies.includes(draft.currency as ResourceRecord["currency"]))
    throw new Error("请选择支持的币种。");
  const trafficNote = draft.trafficNote.trim();
  if (trafficNote.length > 160) throw new Error("流量备注不能超过 160 字。");
  if (
    monthlyCost === undefined &&
    monthlyTrafficGb === undefined &&
    !trafficNote
  )
    return undefined;
  return {
    monthlyCost,
    currency: draft.currency as ResourceRecord["currency"],
    monthlyTrafficGb,
    trafficNote: trafficNote || undefined,
  };
}
export function recordSummary(record?: ResourceRecord) {
  return {
    cost:
      record?.monthlyCost === undefined
        ? "未记录"
        : `${record.currency} ${record.monthlyCost.toLocaleString("zh-CN", { maximumFractionDigits: 2 })} / 月`,
    traffic:
      record?.monthlyTrafficGb === undefined
        ? "未记录"
        : `${record.monthlyTrafficGb.toLocaleString("zh-CN", { maximumFractionDigits: 2 })} GB / 月`,
  };
}
// Informational metadata never invalidates subscription checks or releases.
export function sourceConfigurationChanged(previous: Source, current: Source) {
  const { record: _previousRecord, ...before } = previous;
  const { record: _currentRecord, ...after } = current;
  return JSON.stringify(before) !== JSON.stringify(after);
}

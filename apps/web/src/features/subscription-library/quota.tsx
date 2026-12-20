import { useState } from "react";
import { Gauge } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  okSchema,
  quotaBytes,
  type QuotaSummary,
  type Source,
  type SubscriptionInput,
  type SubscriptionQuota,
} from "@palsproxy/contracts";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Button } from "../../components/ui/button";
import { Checkbox } from "../../components/ui/checkbox";
import { SelectField } from "../../components/fields";
import { formatDate, siteDateTimeFormat } from "../../i18n";
import { formatBytes } from "../../lib/format-bytes";
import { Feedback } from "../circle/common";
import { useCircleCommand } from "../circle/hooks";
import { DetailPanel } from "./detail-panel";

type Unit = "GB" | "GiB" | "B";
function decimal(bytes: string, unit: Unit) {
  if (!bytes || unit === "B") return bytes;
  const digits = unit === "GiB" ? 30 : 9;
  // Multiplying by 5^30 gives the exact decimal expansion of bytes / 2^30.
  const all = unit === "GiB" ? String(BigInt(bytes) * 5n ** 30n) : bytes;
  const padded = all.padStart(digits + 1, "0");
  return (padded.slice(0, -digits) + "." + padded.slice(-digits))
    .replace(/0+$/, "")
    .replace(/\.$/, "");
}
function display(
  bytes: bigint | string,
  unit: Unit | undefined,
  locale: string,
) {
  const count = BigInt(bytes);
  if (!unit || (count > 0n && count < 10000000n && unit !== "B"))
    return formatBytes(String(count), locale);
  const value =
    unit === "B" ? count : Number(count) / (unit === "GB" ? 1e9 : 2 ** 30);
  return (
    new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value) +
    " " +
    unit
  );
}
function Amount({
  value,
  onChange,
  disabled,
  initialUnit = "GB",
}: {
  value: string;
  onChange: (bytes: string, unit: Unit) => void;
  disabled: boolean;
  initialUnit?: Unit;
}) {
  const { t } = useTranslation();
  const [unit, setUnit] = useState<Unit>(initialUnit);
  const [amount, setAmount] = useState(() => decimal(value, initialUnit));
  const invalid = !quotaBytes(amount, unit);
  return (
    <div className="grid min-w-0 gap-1">
      <div className="flex gap-2">
        <Input
          aria-label={t("quota.amount")}
          aria-invalid={invalid && !!amount}
          inputMode="decimal"
          disabled={disabled}
          placeholder={t("quota.amount")}
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            onChange(quotaBytes(e.target.value, unit) ?? "", unit);
          }}
        />
        <SelectField
          className="w-24 shrink-0"
          aria-label={t("quota.unit")}
          disabled={disabled}
          value={unit}
          onChange={(e) => {
            const next = e.target.value as Unit;
            setUnit(next);
            onChange(quotaBytes(amount, next) ?? "", next);
          }}
        >
          {["GB", "GiB", "B"].map((u) => (
            <option key={u}>{u}</option>
          ))}
        </SelectField>
      </div>
      {invalid && (
        <span className="text-xs text-muted-foreground">
          {t("quota.positive")}
        </span>
      )}
    </div>
  );
}
const charged = (usage: QuotaSummary) =>
  BigInt(usage.charged_up) + BigInt(usage.charged_down);
export function QuotaSummaryLine({
  usage,
  expires,
}: {
  usage: QuotaSummary;
  expires?: number | null;
}) {
  const { t, i18n } = useTranslation();
  const bytes = (v: string | bigint) =>
    display(v, usage.unit ?? (usage.limit ? "GB" : undefined), i18n.language);
  const used = charged(usage);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm tabular-nums">
      {(usage.expired || usage.exhausted) && (
        <strong className="text-destructive">
          {t(usage.expired ? "quota.expired" : "quota.exhausted")}
        </strong>
      )}
      {usage.sampled_at ? (
        <span>
          {usage.limit
            ? t("quota.used", { used: bytes(used), limit: bytes(usage.limit) })
            : t("quota.actual", {
                amount: bytes(BigInt(usage.up) + BigInt(usage.down)),
              })}
        </span>
      ) : (
        <span>
          {t("subscriptions.unreported")}
          {usage.limit && " / " + bytes(usage.limit)}
        </span>
      )}
      {usage.sampled_at && usage.remaining !== null && (
        <span>{t("quota.remaining", { amount: bytes(usage.remaining) })}</span>
      )}
      {usage.reset_at && (
        <span className="text-muted-foreground">
          {t("quota.next", { at: formatDate(usage.reset_at) })}
        </span>
      )}
      {expires && (
        <span className="text-muted-foreground">
          {t("quota.until", { at: formatDate(expires) })}
        </span>
      )}
      {usage.partial && <span>{t("quota.partial")}</span>}
    </div>
  );
}
export function QuotaOverview({
  id,
  revision,
  usage,
  expires,
}: {
  id: string;
  revision: number;
  usage: QuotaSummary;
  expires?: number | null;
}) {
  const { t, i18n } = useTranslation();
  const command = useCircleCommand(okSchema);
  const [amount, setAmount] = useState("");
  const [open, setOpen] = useState(false);
  return (
    <section className="grid gap-3 rounded-lg border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <QuotaSummaryLine usage={usage} expires={expires} />
        {usage.limit && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setOpen(!open)}
          >
            {t("quota.add")}
          </Button>
        )}
      </div>
      {usage.limit && usage.sampled_at && (
        <div
          role="presentation"
          className="h-1.5 overflow-hidden rounded-full bg-muted"
        >
          <div
            className={
              usage.exhausted ? "h-full bg-destructive" : "h-full bg-primary"
            }
            style={{
              width:
                Math.min(
                  100,
                  Number((charged(usage) * 1000n) / BigInt(usage.limit)) / 10,
                ) + "%",
            }}
          />
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {usage.extra !== "0" &&
          t("quota.extra", {
            amount: display(usage.extra, usage.unit ?? "GB", i18n.language),
          }) + " · "}
        {usage.since &&
          t("quota.since", { at: formatDate(Date.parse(usage.since) / 1000) }) +
            " · "}
        {usage.sampled_at &&
          t("quota.asOf", {
            at: formatDate(Date.parse(usage.sampled_at) / 1000),
          })}
        {usage.exhausted && " " + t("quota.recovery")}
      </p>
      {open && (
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <Amount
            initialUnit={usage.unit}
            value={amount}
            onChange={setAmount}
            disabled={command.isPending}
          />
          <Button
            type="button"
            disabled={!amount || command.isPending}
            onClick={() =>
              command.mutate(
                {
                  path: "/subscriptions/" + id + "/quota-adjustments",
                  revision,
                  input: { bytes: amount, period: usage.period },
                },
                {
                  onSuccess: () => {
                    setAmount("");
                    setOpen(false);
                  },
                },
              )
            }
          >
            {t("quota.applyExtra")}
          </Button>
          <p className="hint">
            {t(usage.reset_at ? "quota.temporary" : "quota.permanent")}
          </p>
          <Feedback error={command.error} />
        </div>
      )}
    </section>
  );
}

export function QuotaFields({
  draft,
  usage,
  sources,
  disabled,
  nested,
  change,
}: {
  draft: SubscriptionInput;
  usage?: QuotaSummary;
  sources: (Source | undefined)[];
  disabled: boolean;
  nested: boolean;
  change: (value: Partial<SubscriptionInput>) => void;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const q = draft.quota ?? { mode: "unlimited" };
  const eligible =
    sources.length > 0 && sources.every((s) => s?.kind === "managed");
  const limit =
    q.mode === "unlimited" || !q.bytes
      ? null
      : BigInt(q.bytes) +
        (q.mode === "monthly" ? BigInt(usage?.extra ?? 0) : 0n);
  const wouldStop =
    usage && !usage.exhausted && limit !== null && charged(usage) >= limit;
  const setQuota = (quota: SubscriptionQuota) =>
    change({ quota, confirm_exhaustion: undefined });
  const expires = draft.expires_at ? new Date(draft.expires_at * 1000) : null;
  return (
    <DetailPanel
      id="subscription-quota"
      nested={nested}
      icon={Gauge}
      title={t("quota.title")}
      open={open}
      onOpenChange={setOpen}
      summary={
        t("quota." + q.mode) +
        (draft.disclose_usage ? " · " + t("quota.shown") : "")
      }
    >
      <div className="grid gap-4">
        <div className="grid gap-2 sm:grid-cols-2">
          <SelectField
            aria-label={t("quota.mode")}
            value={q.mode}
            disabled={disabled}
            onChange={(e) => {
              const bytes = q.mode === "unlimited" ? "" : q.bytes;
              const unit = q.mode === "unlimited" ? "GB" : q.unit;
              setQuota(
                e.target.value === "monthly"
                  ? {
                      mode: "monthly",
                      bytes,
                      unit,
                      reset_day: 1,
                      timezone: siteDateTimeFormat(
                        i18n.language,
                      ).resolvedOptions().timeZone,
                    }
                  : e.target.value === "once"
                    ? { mode: "once", bytes, unit }
                    : { mode: "unlimited" },
              );
            }}
          >
            <option value="unlimited">{t("quota.unlimited")}</option>
            <option value="monthly" disabled={!eligible}>
              {t("quota.monthly")}
            </option>
            <option value="once" disabled={!eligible}>
              {t("quota.once")}
            </option>
          </SelectField>
          {q.mode !== "unlimited" && (
            <Amount
              initialUnit={q.unit}
              value={q.bytes}
              disabled={disabled}
              onChange={(bytes, unit) => setQuota({ ...q, bytes, unit })}
            />
          )}
          {q.mode === "monthly" && (
            <>
              <div className="grid gap-1">
                <Label htmlFor="quota-day">{t("quota.resetDay")}</Label>
                <SelectField
                  id="quota-day"
                  disabled={disabled}
                  value={String(q.reset_day)}
                  onChange={(e) =>
                    setQuota({ ...q, reset_day: +e.target.value })
                  }
                >
                  {Array.from({ length: 31 }, (_, i) => (
                    <option key={i} value={String(i + 1)}>
                      {i + 1}
                    </option>
                  ))}
                </SelectField>
              </div>
              <div className="grid gap-1">
                <Label htmlFor="quota-zone">{t("quota.zone")}</Label>
                <Input
                  id="quota-zone"
                  value={q.timezone}
                  disabled={disabled}
                  onChange={(e) => setQuota({ ...q, timezone: e.target.value })}
                />
              </div>
            </>
          )}
        </div>
        <div className="space-y-1 text-sm text-muted-foreground">
          {!eligible && <p>{t("quota.mixed")}</p>}
          {sources
            .filter((s) => s?.kind === "managed")
            .map((s) => (
              <p key={s!.id}>
                {s!.name} ·{" "}
                {s!.record.billing_direction === "both"
                  ? "2×"
                  : s!.record.billing_direction &&
                      s!.record.billing_direction !== "unknown"
                    ? "1×"
                    : t("quota.unknown")}
              </p>
            ))}
          {q.mode !== "unlimited" && <p>{t("quota.debit")}</p>}
          {q.mode === "monthly" && <p>{t("quota.calendar")}</p>}
          {q.mode !== "unlimited" && limit !== null && usage?.sampled_at && (
            <p>
              {t("quota.preview", {
                used: display(charged(usage), q.unit ?? "GB", i18n.language),
                remaining: display(
                  limit > charged(usage) ? limit - charged(usage) : 0n,
                  q.unit ?? "GB",
                  i18n.language,
                ),
              })}
            </p>
          )}
        </div>
        {wouldStop && (
          <Label className="text-destructive">
            <Checkbox
              disabled={disabled}
              checked={!!draft.confirm_exhaustion}
              onCheckedChange={(yes) =>
                change({
                  confirm_exhaustion: yes
                    ? { charged: String(charged(usage)), period: usage.period }
                    : undefined,
                })
              }
            />
            {t("quota.confirm")}
          </Label>
        )}
        <div className="grid gap-1">
          <Label htmlFor="quota-expire">{t("quota.expiry")}</Label>
          <Input
            id="quota-expire"
            type="datetime-local"
            disabled={disabled}
            value={
              expires
                ? new Date(
                    expires.getTime() - expires.getTimezoneOffset() * 60000,
                  )
                    .toISOString()
                    .slice(0, 16)
                : ""
            }
            onChange={(e) =>
              change({
                expires_at: e.target.value
                  ? Math.floor(Date.parse(e.target.value) / 1000)
                  : null,
              })
            }
          />
        </div>
        <div className="space-y-1">
          <Label>
            <Checkbox
              disabled={disabled}
              checked={!!draft.disclose_usage}
              onCheckedChange={(value) =>
                change({ disclose_usage: value === true })
              }
            />
            {t("quota.disclose")}
          </Label>
          <p className="hint">{t("quota.privacy")}</p>
        </div>
      </div>
    </DetailPanel>
  );
}

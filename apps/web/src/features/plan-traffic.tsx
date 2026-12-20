import { useState } from "react";
import { useTranslation } from "react-i18next";
import { okSchema, quotaBytes, type Traffic } from "@palsproxy/contracts";
import { SelectField } from "../components/fields";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Modal } from "../components/ui/common";
import { siteDateTimeFormat } from "../i18n";
import { formatBytes } from "../lib/format-bytes";
import { Feedback } from "./circle/common";
import { useCircleCommand } from "./circle/hooks";

type Plan = NonNullable<Traffic["quota"]>;

function allowance(n: bigint, locale: string) {
  if (n > 0n && n < 10000000n) return formatBytes(String(n), locale);
  return (
    (Number(n) / 1e9).toLocaleString(locale, {
      maximumFractionDigits: 2,
    }) + " GB"
  );
}

export function PlanTraffic({
  id,
  quota: q,
  serverName,
  price,
}: {
  id: string;
  quota: Plan;
  serverName?: string;
  price?: string;
}) {
  const { t, i18n } = useTranslation();
  // Pin the period and revision seen when the dialog opened, even across refetches.
  const [editing, setEditing] = useState<Plan | null>(null);
  const used = BigInt(q.used),
    limit = BigInt(q.limit);
  const known = !q.partial && (q.reported || q.calibrated_at !== null);
  const bytes = (n: bigint) => allowance(n, i18n.language);
  const percent = new Intl.NumberFormat(i18n.language, { style: "percent" });
  return (
    <div className="grid w-full min-w-0 gap-1 text-left text-xs tabular-nums text-muted-foreground">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <span className="text-foreground">
          {known
            ? t("plan.used", { used: bytes(used), limit: bytes(limit) })
            : t("plan.limit", { limit: bytes(limit) })}
        </span>
        {known && <span>{percent.format(Number(used) / Number(limit))}</span>}
      </div>
      {known && (
        <progress
          aria-label={t("traffic.quota")}
          className="h-1.5 w-full appearance-none overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-foreground [&::-moz-progress-bar]:bg-foreground"
          value={Number(used > limit ? limit : used)}
          max={Number(limit)}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        {known ? (
          <span className={used >= limit ? "text-destructive" : undefined}>
            {t(used > limit ? "plan.over" : "plan.left", {
              value: bytes(used > limit ? used - limit : limit - used),
            })}
          </span>
        ) : (
          <span>{t(q.partial ? "traffic.partial" : "plan.noData")}</span>
        )}
        {price && <span>{price}</span>}
        {serverName && (
          <Button
            variant="link"
            className="h-auto p-0 text-xs text-info"
            onClick={() => setEditing(q)}
          >
            {t("plan.calibrate")}
          </Button>
        )}
      </div>
      {price === undefined && (
        <span>
          {t("plan.reset", { day: q.reset_day, factor: q.multiplier })}
        </span>
      )}
      {editing && serverName && (
        <Calibration
          id={id}
          name={serverName}
          quota={editing}
          close={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function Calibration({
  id,
  name,
  quota: q,
  close,
}: {
  id: string;
  name: string;
  quota: Plan;
  close: () => void;
}) {
  const { t, i18n } = useTranslation();
  const mutation = useCircleCommand(okSchema);
  const [kind, setKind] = useState("used");
  const [value, setValue] = useState("");
  const input = value.trim();
  const raw = /^0+(\.0+)?$/.test(input) ? "0" : quotaBytes(input, "GB");
  const limit = BigInt(q.limit);
  const tooHigh = kind === "left" && raw !== null && BigInt(raw) > limit;
  const used =
    raw === null || tooHigh
      ? null
      : kind === "used"
        ? BigInt(raw)
        : limit - BigInt(raw);
  const bytes = (n: bigint) => allowance(n, i18n.language);
  const save = (amount: bigint | null) =>
    mutation.mutate(
      {
        path: "/machines/" + id + "/traffic-calibration",
        method: "PUT",
        revision: q.revision,
        input: {
          period_start: q.period_start,
          used_bytes: amount?.toString() ?? null,
        },
      },
      { onSuccess: close },
    );
  return (
    <Modal
      open
      onOpenChange={(open) => !open && !mutation.isPending && close()}
      title={t("plan.title")}
      description={name}
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (used !== null && !mutation.isPending) save(used);
        }}
      >
        <div className="grid gap-1 rounded-md bg-muted p-3 text-sm">
          <span>
            {t("plan.limit", { limit: bytes(limit) })} ·{" "}
            {t("plan.reset", { day: q.reset_day, factor: q.multiplier })}
          </span>
          {q.calibrated_at && q.calibrated_bytes !== null && (
            <span>
              {t("plan.last", {
                at: siteDateTimeFormat(i18n.language, {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(q.calibrated_at)),
                amount: bytes(BigInt(q.calibrated_bytes)),
              })}
            </span>
          )}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="provider-value">{t("plan.reading")}</Label>
          <div className="flex items-center gap-2">
            <SelectField
              aria-label={t("plan.kind")}
              value={kind}
              className="w-32 shrink-0"
              disabled={mutation.isPending}
              onChange={(event) => setKind(event.target.value)}
            >
              <option value="used">{t("plan.inputUsed")}</option>
              <option value="left">{t("plan.inputLeft")}</option>
            </SelectField>
            <Input
              id="provider-value"
              autoFocus
              required
              inputMode="decimal"
              maxLength={50}
              disabled={mutation.isPending}
              aria-invalid={!!input && used === null}
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
            <span className="text-sm">GB</span>
          </div>
          {input && used === null && (
            <span role="alert" className="text-sm text-destructive">
              {t(tooHigh ? "plan.tooHigh" : "plan.invalid")}
            </span>
          )}
          {used !== null && (
            <span className="text-sm tabular-nums" role="status">
              {t("plan.preview", { value: bytes(used) })} ·{" "}
              {t(used > limit ? "plan.over" : "plan.left", {
                value: bytes(used > limit ? used - limit : limit - used),
              })}
            </span>
          )}
        </div>
        <p className="hint">{t("plan.hint", { factor: q.multiplier })}</p>
        <Feedback error={mutation.error} />
        <div className="flex flex-wrap items-center justify-end gap-2">
          {q.calibrated_at && (
            <Button
              type="button"
              variant="ghost"
              className="mr-auto"
              disabled={mutation.isPending}
              onClick={() => save(null)}
            >
              {t("plan.clear")}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={mutation.isPending}
            onClick={close}
          >
            {t("plan.cancel")}
          </Button>
          <Button type="submit" disabled={mutation.isPending || used === null}>
            {t("plan.save")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

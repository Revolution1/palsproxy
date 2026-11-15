import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { Source } from "@palsproxy/contracts";
import { SelectField } from "../../components/fields";
import { Label } from "../../components/ui/label";
import { HelpTip } from "../../components/help-tip";
import { FieldError } from "../../components/form-feedback";
import { formatDate } from "../../i18n";

type Interval = 3600 | 21600 | 43200 | 86400 | null | undefined;
export function SourceRefreshFields({
  value,
  onChange,
  preserve = false,
  disabled,
  invalid,
}: {
  value: Interval;
  onChange: (value: Interval) => void;
  preserve?: boolean;
  disabled?: boolean;
  invalid?: unknown;
}) {
  const { t } = useTranslation(),
    id = useId();
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-2">
        <Label htmlFor={id}>{t("sourceRefresh.label")}</Label>
        <HelpTip label={t("sourceRefresh.help")}>
          {t("sourceRefresh.hint")}
        </HelpTip>
      </div>
      <SelectField
        id={id}
        value={
          value === undefined
            ? preserve
              ? "keep"
              : "manual"
            : value === null
              ? "manual"
              : String(value)
        }
        disabled={disabled}
        aria-invalid={!!invalid}
        aria-describedby={id + "-error"}
        onChange={(e) =>
          onChange(
            e.target.value === "keep"
              ? undefined
              : e.target.value === "manual"
                ? null
                : (Number(e.target.value) as Interval),
          )
        }
      >
        {preserve && <option value="keep">{t("sourceRefresh.keep")}</option>}
        <option value="manual">{t("sourceRefresh.manual")}</option>
        {([3600, 21600, 43200, 86400] as const).map((interval) => (
          <option key={interval} value={interval}>
            {t(`sourceRefresh.intervals.${interval}`)}
          </option>
        ))}
      </SelectField>
      <FieldError id={id + "-error"} invalid={invalid} />
    </div>
  );
}

export function SourceRefreshStatus({ source }: { source: Source }) {
  const { t } = useTranslation(),
    refresh = source.remote?.refresh;
  if (!refresh || refresh.status === "disabled")
    return <p className="hint">{t("sourceRefresh.manualStatus")}</p>;
  return (
    <div className="grid gap-2 text-sm" aria-live="polite">
      <p>
        {t("sourceRefresh.current", {
          interval: t(`sourceRefresh.intervals.${refresh.interval_seconds!}`),
          authorization: t(
            `sourceRefresh.authorization.${refresh.authorization}`,
          ),
        })}
      </p>
      <p className="text-muted-foreground">
        {refresh.status === "blocked"
          ? t("sourceRefresh.blocked")
          : source.refresh_paused || source.status === "archived"
            ? t("sourceRefresh.paused")
            : t("sourceRefresh.next", {
                date:
                  refresh.next_run_at === null
                    ? "—"
                    : formatDate(refresh.next_run_at),
              })}
      </p>
      {refresh.last_attempt_at !== null && (
        <p className="text-muted-foreground">
          {t("sourceRefresh.last", {
            date: formatDate(refresh.last_attempt_at),
            count: refresh.consecutive_failures,
          })}
        </p>
      )}
    </div>
  );
}

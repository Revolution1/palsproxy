import { useId } from "react";
import { useTranslation } from "react-i18next";
import {
  echConfigListSchema,
  echDnsSchema,
  type ECHDNS,
  echOptionsSchema,
} from "@palsproxy/contracts";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Label } from "./ui/label";
import { HelpTip } from "./help-tip";
import { FieldError } from "./form-feedback";

export function ECHServerFields({
  value,
  onChange,
  disabled = false,
}: {
  value?: { public_name: string };
  onChange: (value: { public_name: string } | undefined) => void;
  disabled?: boolean;
}) {
  const id = useId(),
    { t } = useTranslation();
  const invalid = !!value && !echOptionsSchema.safeParse(value).success;
  return (
    <section className="space-y-4 rounded-lg border p-4">
      <div className="flex items-center gap-3">
        <Checkbox
          id={id}
          checked={!!value}
          disabled={disabled}
          onCheckedChange={(checked) =>
            onChange(checked === true ? { public_name: "" } : undefined)
          }
        />
        <Label htmlFor={id}>{t("ech.enable")}</Label>
        <HelpTip label={t("ech.enable")}>{t("ech.serverHint")}</HelpTip>
      </div>
      {value && (
        <div className="space-y-2">
          <Label htmlFor={id + "-name"}>{t("ech.publicName")}</Label>
          <Input
            id={id + "-name"}
            value={value.public_name}
            placeholder="public.example.com"
            disabled={disabled}
            autoComplete="off"
            aria-invalid={invalid}
            aria-describedby={
              id + "-hint" + (invalid ? " " + id + "-error" : "")
            }
            onChange={(event) => onChange({ public_name: event.target.value })}
          />
          <p id={id + "-hint"} className="text-sm text-muted-foreground">
            {t("ech.serverHint")}
          </p>
          <FieldError id={id + "-error"} invalid={invalid} />
        </div>
      )}
    </section>
  );
}
export function ECHClientField({
  value,
  dns,
  onChange,
  disabled = false,
  error,
}: {
  value?: string;
  dns?: ECHDNS;
  onChange: (config?: string, dns?: ECHDNS) => void;
  disabled?: boolean;
  error?: unknown;
}) {
  const id = useId(),
    { t } = useTranslation();
  const invalid =
    !!error ||
    (dns
      ? !echDnsSchema.safeParse(dns).success
      : !!value && !echConfigListSchema.safeParse(value).success);
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Checkbox
          id={id + "-dns"}
          disabled={disabled}
          checked={!!dns}
          onCheckedChange={(checked) =>
            onChange(undefined, checked === true ? {} : undefined)
          }
        />
        <Label htmlFor={id + "-dns"}>{t("ech.dns")}</Label>
      </div>
      {dns ? (
        <>
          <Label htmlFor={id}>{t("ech.queryName")}</Label>
          <Input
            id={id}
            value={dns.query_server_name ?? ""}
            disabled={disabled}
            maxLength={254}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={invalid}
            aria-describedby={id + "-hint" + (invalid ? " " + id + "-error" : "")}
            onChange={(event) =>
              onChange(
                undefined,
                event.target.value
                  ? { query_server_name: event.target.value }
                  : {},
              )
            }
          />
          <p id={id + "-hint"} className="text-sm text-muted-foreground">
            {t("ech.dnsHint")}
          </p>
        </>
      ) : (
        <>
          <Label htmlFor={id}>
            {t("ech.client")}{" "}
            <HelpTip label={t("ech.client")}>{t("ech.clientHint")}</HelpTip>
          </Label>
          <Textarea
            id={id}
            className="min-h-24 break-all font-mono text-xs"
            value={value ?? ""}
            maxLength={4096}
            disabled={disabled}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={invalid}
            aria-describedby={
              id + "-hint" + (invalid ? " " + id + "-error" : "")
            }
            onChange={(event) => onChange(event.target.value || undefined)}
          />
          <p id={id + "-hint"} className="text-sm text-muted-foreground">
            {t("ech.clientHint")}
          </p>
        </>
      )}
      <FieldError id={id + "-error"} invalid={invalid} />
    </div>
  );
}

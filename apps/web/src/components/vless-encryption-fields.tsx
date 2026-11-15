import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Trash2, ChevronDown } from "lucide-react";
import {
  vlessEncryptionOptionsSchema,
  vlessClientEncryptionSchema,
  vlessPaddingSchema,
  type VlessEncryptionOptions,
} from "@palsproxy/contracts";
import { Label } from "./ui/label";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Checkbox } from "./ui/checkbox";
import { Button } from "./ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./ui/collapsible";
import { SelectField } from "./fields";
import { FieldError } from "./form-feedback";
import { HelpTip } from "./help-tip";

export function VlessClientEncryptionField({
  value,
  onChange,
  disabled = false,
  error,
}: {
  value?: string;
  onChange: (value: string | undefined) => void;
  disabled?: boolean;
  error?: unknown;
}) {
  const id = useId(),
    { t } = useTranslation();
  const invalid =
    !!error ||
    (!!value && !vlessClientEncryptionSchema.safeParse(value).success);
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>
        {t("vlessEncryption.client")}{" "}
        <HelpTip label={t("vlessEncryption.client")}>
          {t("vlessEncryption.sourceHint")}
        </HelpTip>
      </Label>
      <Textarea
        id={id}
        className="min-h-24 break-all font-mono text-xs"
        value={value ?? ""}
        maxLength={16384}
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={invalid}
        aria-describedby={id + "-hint" + (invalid ? " " + id + "-error" : "")}
        placeholder="mlkem768x25519plus.native.0rtt.…"
        onChange={(e) => onChange(e.target.value || undefined)}
      />
      <p id={id + "-hint"} className="text-sm text-muted-foreground">
        {t("vlessEncryption.sourceHint")}
      </p>
      <FieldError id={id + "-error"} invalid={invalid} />
    </div>
  );
}

export function VlessServerEncryptionFields({
  value,
  onChange,
  disabled = false,
}: {
  value?: VlessEncryptionOptions;
  onChange: (value: VlessEncryptionOptions | undefined) => void;
  disabled?: boolean;
}) {
  const id = useId(),
    { t } = useTranslation();
  const update = (patch: Partial<VlessEncryptionOptions>) => {
    if (value) onChange({ ...value, ...patch });
  };
  return (
    <section className="space-y-4 rounded-lg border p-4">
      <div className="flex items-center gap-3">
        <Checkbox
          id={id + "-enabled"}
          checked={!!value}
          disabled={disabled}
          onCheckedChange={(checked) =>
            onChange(
              checked === true
                ? vlessEncryptionOptionsSchema.parse({})
                : undefined,
            )
          }
        />
        <Label className="m-0!" htmlFor={id + "-enabled"}>
          {t("vlessEncryption.enabled")}
        </Label>
        <HelpTip label={t("vlessEncryption.enabled")}>
          {t("vlessEncryption.compatibility")}
        </HelpTip>
      </div>
      {value && (
        <>
          <p className="text-sm text-muted-foreground">
            {t("vlessEncryption.managedHint")}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={id + "-mode"}>{t("vlessEncryption.mode")}</Label>
              <SelectField
                id={id + "-mode"}
                disabled={disabled}
                value={value.mode}
                onChange={(e) =>
                  update({
                    mode: e.target.value as VlessEncryptionOptions["mode"],
                  })
                }
              >
                {["native", "xorpub", "random"].map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </SelectField>
            </div>
            <div className="space-y-2">
              <Label htmlFor={id + "-rtt"}>{t("vlessEncryption.rtt")}</Label>
              <SelectField
                id={id + "-rtt"}
                disabled={disabled}
                value={value.rtt}
                onChange={(e) =>
                  update({
                    rtt: e.target.value as VlessEncryptionOptions["rtt"],
                  })
                }
              >
                <option value="0rtt">0-RTT</option>
                <option value="1rtt">1-RTT</option>
              </SelectField>
            </div>
          </div>
          <div className="space-y-3">
            <p className="text-sm font-medium">
              {t("vlessEncryption.authentications")}
            </p>
            {value.authentications.map((auth, index) => (
              <div key={index} className="flex items-center gap-2">
                <Label htmlFor={id + "-auth-" + index} className="shrink-0">
                  {index + 1}
                </Label>
                <SelectField
                  id={id + "-auth-" + index}
                  aria-label={t("vlessEncryption.authentication", {
                    index: index + 1,
                  })}
                  disabled={disabled}
                  value={auth}
                  onChange={(e) =>
                    update({
                      authentications: value.authentications.map((v, i) =>
                        i === index
                          ? (e.target.value as "x25519" | "mlkem768")
                          : v,
                      ),
                    })
                  }
                >
                  <option value="x25519">X25519</option>
                  <option value="mlkem768">ML-KEM-768</option>
                </SelectField>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={disabled || value.authentications.length === 1}
                  aria-label={t("vlessEncryption.removeAuthentication", {
                    index: index + 1,
                  })}
                  onClick={() =>
                    update({
                      authentications: value.authentications.filter(
                        (_, i) => i !== index,
                      ),
                    })
                  }
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || value.authentications.length >= 8}
              onClick={() =>
                update({
                  authentications: [...value.authentications, "mlkem768"],
                })
              }
            >
              <Plus className="size-4" />
              {t("vlessEncryption.addAuthentication")}
            </Button>
          </div>
          <Collapsible
            defaultOpen={
              !!(
                value.reuse_seconds_max ||
                value.client_padding ||
                value.server_padding
              )
            }
            className="space-y-4"
          >
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="px-0"
                disabled={disabled}
              >
                {t("vlessEncryption.advanced")}
                <ChevronDown className="size-4" />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                {(["reuse_seconds", "reuse_seconds_max"] as const).map(
                  (key) => (
                    <div key={key} className="space-y-2">
                      <Label htmlFor={id + key}>
                        {t("vlessEncryption." + key)}
                      </Label>
                      <Input
                        id={id + key}
                        disabled={disabled}
                        type="number"
                        min={0}
                        max={86400}
                        required={key === "reuse_seconds"}
                        value={value[key] ?? ""}
                        onChange={(e) =>
                          update({
                            [key]:
                              e.target.value === ""
                                ? key === "reuse_seconds"
                                  ? 0
                                  : undefined
                                : Number(e.target.value),
                          })
                        }
                      />
                    </div>
                  ),
                )}
              </div>
              <FieldError
                invalid={
                  value.reuse_seconds_max !== undefined &&
                  value.reuse_seconds_max < value.reuse_seconds
                }
              />
              {(["client_padding", "server_padding"] as const).map((key) => (
                <div key={key} className="space-y-2">
                  <Label htmlFor={id + key}>
                    {t("vlessEncryption." + key)}
                  </Label>
                  <Input
                    id={id + key}
                    disabled={disabled}
                    maxLength={320}
                    value={value[key] ?? ""}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="100-35-80.50-0-1"
                    onChange={(e) =>
                      update({ [key]: e.target.value || undefined })
                    }
                  />
                  <FieldError
                    invalid={
                      !!value[key] &&
                      !vlessPaddingSchema.safeParse(value[key]).success
                    }
                  />
                </div>
              ))}
              <p className="text-sm text-muted-foreground">
                {t("vlessEncryption.advancedHint")}
              </p>
            </CollapsibleContent>
          </Collapsible>
          <p className="text-sm text-muted-foreground">
            {t("vlessEncryption.compatibility")}
          </p>
        </>
      )}
    </section>
  );
}

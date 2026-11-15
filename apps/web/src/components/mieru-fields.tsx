import { HelpTip } from "./help-tip";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import {
  mieruClientFields,
  mieruTransportSchema,
  type ManualNodeEdit,
} from "@palsproxy/contracts";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { SelectField } from "./fields";

type Options = Pick<
  Extract<ManualNodeEdit, { protocol: "mieru" }>,
  "traffic_pattern" | "transport" | "port_range" | "multiplexing" | "handshake_mode"
>;
export function MieruFields({
  value,
  onChange,
  client = false,
  disabled = false,
}: {
  value: Options;
  onChange: (value: Options) => void;
  client?: boolean;
  disabled?: boolean;
}) {
  const id = useId(),
    { t } = useTranslation();
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-center gap-1">
          <Label htmlFor={id + "transport"}>{t("nodeTransport.network")}</Label>
          <HelpTip label={t("nodeTransport.network")}>
            {t("mieru.transportHint")}
          </HelpTip>
        </div>
        <SelectField
          id={id + "transport"}
          disabled={disabled}
          value={value.transport}
          onChange={(event) => {
            const parsed = mieruTransportSchema.safeParse(event.target.value);
            if (parsed.success) onChange({ ...value, transport: parsed.data });
          }}
        >
          <option value="tcp">TCP</option>
          <option value="udp">UDP</option>
        </SelectField>
      </div>
      <div className="space-y-2"><div className="flex items-center gap-1"><Label htmlFor={id+'pattern'}>{t('mieru.trafficPattern')}</Label><HelpTip label={t('mieru.trafficPattern')}>{t('mieru.patternHint')}</HelpTip></div><Input id={id+'pattern'} className="font-mono" value={value.traffic_pattern??''} maxLength={8192} disabled={disabled} onChange={event=>{const {traffic_pattern,...rest}=value;onChange(event.target.value?{...rest,traffic_pattern:event.target.value}:rest)}}/><p className="text-sm text-muted-foreground">{t('mieru.patternHint')}</p></div>
      {client && (
        <>
          <div className="space-y-2">
            <Label htmlFor={id + "ports"}>{t("mieru.portRange")}</Label>
            <Input
              id={id + "ports"}
              value={value.port_range ?? ""}
              maxLength={11}
              placeholder="20000-20010"
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  ...value,
                  port_range: event.target.value || undefined,
                })
              }
            />
            <p className="text-sm text-muted-foreground">
              {t("mieru.rangeHint")}
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={id + "multiplex"}>
                {t("mieru.multiplexing")}
              </Label>
              <SelectField
                id={id + "multiplex"}
                value={value.multiplexing ?? "default"}
                disabled={disabled}
                onChange={(event) => {
                  const result = mieruClientFields.multiplexing.safeParse(
                    event.target.value === "default"
                      ? undefined
                      : event.target.value,
                  );
                  if (result.success)
                    onChange({ ...value, multiplexing: result.data });
                }}
              >
                <option value="default">{t("mieru.default")}</option>
                {mieruClientFields.multiplexing
                  .unwrap()
                  .options.map((option) => (
                    <option key={option} value={option}>
                      {t("mieru." + option)}
                    </option>
                  ))}
              </SelectField>
            </div>
            <div className="space-y-2">
              <Label htmlFor={id + "handshake"}>{t("mieru.handshake")}</Label>
              <SelectField
                id={id + "handshake"}
                value={value.handshake_mode ?? "default"}
                disabled={disabled}
                onChange={(event) => {
                  const result = mieruClientFields.handshake_mode.safeParse(
                    event.target.value === "default"
                      ? undefined
                      : event.target.value,
                  );
                  if (result.success)
                    onChange({ ...value, handshake_mode: result.data });
                }}
              >
                <option value="default">{t("mieru.default")}</option>
                {mieruClientFields.handshake_mode
                  .unwrap()
                  .options.map((option) => (
                    <option key={option} value={option}>
                      {t("mieru." + option)}
                    </option>
                  ))}
              </SelectField>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

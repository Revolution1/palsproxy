import { useId } from "react";
import { useTranslation } from "react-i18next";
import {
  realityFingerprintSchema,
  type ManualNodeEdit,
} from "@palsproxy/contracts";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { FieldError } from "./form-feedback";

type Vless = Extract<ManualNodeEdit, { protocol: "vless" | "trojan" }>;
export function RealityClientFields({
  value,
  onChange,
  disabled = false,
  errors = {},
}: {
  value: Vless;
  onChange: (value: Vless) => void;
  disabled?: boolean;
  errors?: Record<string, unknown>;
}) {
  const id = useId(),
    { t } = useTranslation();
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor={id + "security"}>{t("reality.security")}</Label>
        <Select
          value={value.security ?? "tls"}
          disabled={disabled}
          onValueChange={(security) => {
            if (
              security !== "none" &&
              security !== "tls" &&
              security !== "reality"
            )
              return;
            if (security === "none") {
              if (value.protocol !== "vless") return;
              const {
                sni,
                skip_cert_verify,
                ech_config_list,
                ech_dns,
                alpn,
                reality_public_key,
                reality_short_id,
                client_fingerprint,
                ...plain
              } = value;
              onChange({ ...plain, security: "none", flow: "", alpn: [] });
              return;
            }
            const {
              reality_public_key,
              reality_short_id,
              client_fingerprint,
              ...rest
            } = value;
            if (security === "tls") {
              onChange({
                ...rest,
                sni: rest.sni || rest.server,
                security: undefined,
              });
              return;
            }
            const {
              ech_config_list,
              ech_dns,
              ws_path,
              ws_host,
              grpc_service_name,
              httpupgrade_path,
              httpupgrade_host,
              xhttp_path,
              xhttp_host,
              xhttp_mode,
              xhttp_extra,
              h2_path,
              h2_host,
              h2_hosts,
              ...tcp
            } = rest;
            if ("skip_cert_verify" in tcp) delete tcp.skip_cert_verify;
            onChange({
              ...tcp,
              sni: tcp.sni || tcp.server,
              security,
              network: "tcp",
              reality_public_key: reality_public_key ?? "",
              reality_short_id: reality_short_id ?? "",
              client_fingerprint: client_fingerprint ?? "chrome",
            });
          }}
        >
          <SelectTrigger id={id + "security"} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="tls">TLS</SelectItem>
            <SelectItem value="reality">Reality</SelectItem>
            {value.protocol === "vless" && (
              <SelectItem value="none">{t("reality.noTLS")}</SelectItem>
            )}
          </SelectContent>
        </Select>
      </div>
      {value.security === "none" && (
        <p className="text-sm text-muted-foreground">
          {t("reality.noTLSHint")}
        </p>
      )}
      {value.security === "reality" && (
        <>
          <div className="space-y-2">
            <Label htmlFor={id + "key"}>{t("reality.publicKey")}</Label>
            <Input
              id={id + "key"}
              value={value.reality_public_key ?? ""}
              maxLength={43}
              disabled={disabled}
              required
              aria-invalid={!!errors.reality_public_key}
              onChange={(event) =>
                onChange({ ...value, reality_public_key: event.target.value })
              }
            />
            <FieldError invalid={errors.reality_public_key} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={id + "short"}>{t("reality.shortID")}</Label>
              <Input
                id={id + "short"}
                value={value.reality_short_id ?? ""}
                maxLength={16}
                disabled={disabled}
                aria-invalid={!!errors.reality_short_id}
                onChange={(event) =>
                  onChange({ ...value, reality_short_id: event.target.value })
                }
              />
              <FieldError invalid={errors.reality_short_id} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={id + "fingerprint"}>
                {t("reality.fingerprint")}
              </Label>
              <Select
                value={value.client_fingerprint ?? "chrome"}
                disabled={disabled}
                onValueChange={(valueText) => {
                  const parsed = realityFingerprintSchema.safeParse(valueText);
                  if (parsed.success)
                    onChange({ ...value, client_fingerprint: parsed.data });
                }}
              >
                <SelectTrigger id={id + "fingerprint"} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {realityFingerprintSchema.options.map((name) => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            {t("reality.sourceHint")}
          </p>
        </>
      )}
    </div>
  );
}

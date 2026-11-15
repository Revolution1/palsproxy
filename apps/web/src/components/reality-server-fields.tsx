import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { managedNodeSettingsSchema, z } from "@palsproxy/contracts";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { SelectField } from "./fields";

type Settings = Extract<
  z.infer<typeof managedNodeSettingsSchema>,
  { protocol: "vless" | "trojan" }
>;
export function RealityServerFields({
  value,
  onChange,
  disabled = false,
}: {
  value: Settings;
  onChange: (value: Settings) => void;
  disabled?: boolean;
}) {
  const id = useId(),
    { t } = useTranslation();
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor={id + "security"}>{t("reality.security")}</Label>
        <SelectField
          id={id + "security"}
          value={value.security ?? "tls"}
          disabled={disabled}
          onChange={(event) => {
            const security = event.target.value;
            if (
              security !== "none" &&
              security !== "tls" &&
              security !== "reality"
            )
              return;
            if (security === "none") {
              if (value.protocol !== "vless") return;
              const {
                server_name,
                ech,
                certificate_ref,
                reality_target,
                reality_short_id,
                ...plain
              } = value;
              onChange({ ...plain, security: "none", flow: "" });
              return;
            }
            const {
              reality_target,
              reality_short_id,
              certificate_ref,
              server_name,
              security: previous,
              ...rest
            } = value;
            if (security === "tls") {
              onChange({
                ...rest,
                server_name: server_name || rest.server,
                certificate_ref: certificate_ref ?? "main",
              });
              return;
            }
            const {
              ech,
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
            onChange({
              ...tcp,
              server_name: server_name || tcp.server,
              security,
              network: "tcp",
              reality_target: reality_target ?? "",
              reality_short_id: reality_short_id ?? "",
            });
          }}
        >
          <option value="tls">TLS</option>
          <option value="reality">Reality</option>
          {value.protocol === "vless" && (
            <option value="none">{t("reality.noTLS")}</option>
          )}
        </SelectField>
      </div>
      {value.security === "none" && (
        <p className="text-sm text-muted-foreground">
          {t("reality.noTLSHint")}
        </p>
      )}
      {value.security === "reality" && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor={id + "target"}>{t("reality.target")}</Label>
              <Input
                id={id + "target"}
                value={value.reality_target ?? ""}
                maxLength={260}
                placeholder="example.com:443"
                required
                disabled={disabled}
                onChange={(event) =>
                  onChange({ ...value, reality_target: event.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="node-server_name">{t("nodes.server_name")}</Label>
              <Input
                id="node-server_name"
                value={value.server_name ?? ""}
                maxLength={253}
                required
                disabled={disabled}
                onChange={(event) =>
                  onChange({ ...value, server_name: event.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={id + "short"}>{t("reality.shortID")}</Label>
              <Input
                id={id + "short"}
                value={value.reality_short_id ?? ""}
                maxLength={16}
                disabled={disabled}
                onChange={(event) =>
                  onChange({ ...value, reality_short_id: event.target.value })
                }
              />
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            {t("reality.managedHint")}
          </p>
        </>
      )}
    </div>
  );
}

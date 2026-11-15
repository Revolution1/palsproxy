import { FieldError } from "./form-feedback";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { ShadowsocksPlugin } from "@palsproxy/contracts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Checkbox } from "./ui/checkbox";
import { HelpTip } from "./help-tip";

export function ShadowsocksPluginFields({
  value,
  onChange,
  server,
  disabled,
  credential,
  errors = {},
}: {
  value?: ShadowsocksPlugin;
  onChange: (value: ShadowsocksPlugin | undefined) => void;
  server: string;
  disabled?: boolean;
  errors?: Record<string, unknown>;
  credential?: {
    value: string;
    preserve: boolean;
    onChange: (value: string) => void;
    error?: unknown;
  };
}) {
  const { t } = useTranslation(),
    id = useId();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="grid gap-2 sm:col-span-2">
        <div className="flex items-center gap-1">
          <Label htmlFor={id + "-type"}>{t("ssPlugin.title")}</Label>
          <HelpTip label={t("ssPlugin.title")}>{t("ssPlugin.hint")}</HelpTip>
        </div>
        <Select
          value={value?.type ?? "none"}
          disabled={disabled}
          onValueChange={(type) =>
            onChange(
              type === "obfs"
                ? { type, mode: "http" }
                : type === "v2ray-plugin"
                  ? {
                      type,
                      mode: "websocket",
                      path: "/",
                      tls: false,
                      mux: false,
                    }
                  : type === "shadow-tls"
                    ? { type, host: server, version: 2 }
                    : type === "restls"
                      ? {
                          type,
                          host: server,
                          version_hint: "tls13",
                          restls_script: "123",
                        }
                      : undefined,
            )
          }
        >
          <SelectTrigger id={id + "-type"} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">{t("ssPlugin.none")}</SelectItem>
            <SelectItem value="obfs">simple-obfs</SelectItem>
            <SelectItem value="v2ray-plugin">
              v2ray-plugin · WebSocket
            </SelectItem>
            <SelectItem value="shadow-tls">ShadowTLS</SelectItem>
            <SelectItem value="restls">Restls</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {value && (
        <>
          {value.type === "obfs" && (
            <div className="grid gap-2">
              <Label htmlFor={id + "-mode"}>{t("ssPlugin.mode")}</Label>
              <Select
                value={value.mode}
                disabled={disabled}
                onValueChange={(mode) => {
                  if (mode === "http" || mode === "tls")
                    onChange({ ...value, mode });
                }}
              >
                <SelectTrigger id={id + "-mode"} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="http">HTTP</SelectItem>
                  <SelectItem value="tls">TLS</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
          <div
            className={
              "grid gap-2" +
              (value.type === "v2ray-plugin" ? " sm:col-span-2" : "")
            }
          >
            <Label htmlFor={id + "-host"}>
              {t(
                value.type === "shadow-tls" || value.type === "restls"
                  ? "ssPlugin.requiredHost"
                  : "ssPlugin.host",
              )}
            </Label>
            <Input
              id={id + "-host"}
              required={value.type === "shadow-tls" || value.type === "restls"}
              aria-invalid={!!errors.host}
              aria-describedby={errors.host ? id + "-host-error" : undefined}
              value={value.host ?? ""}
              maxLength={253}
              disabled={disabled}
              placeholder={value.type === "obfs" ? "www.bing.com" : server}
              onChange={(e) =>
                onChange(
                  value.type === "shadow-tls" || value.type === "restls"
                    ? { ...value, host: e.target.value }
                    : { ...value, host: e.target.value || undefined },
                )
              }
            />
            <FieldError invalid={errors.host} id={id + "-host-error"} />
          </div>
          {value.type === "shadow-tls" && (
            <div className="grid gap-2">
              <Label htmlFor={id + "-version"}>{t("ssPlugin.version")}</Label>
              <Select
                value={String(value.version)}
                disabled={disabled}
                onValueChange={(raw) => {
                  if (raw === "2" || raw === "3")
                    onChange({ ...value, version: Number(raw) as 2 | 3 });
                }}
              >
                <SelectTrigger className="w-full" id={id + "-version"}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="2">ShadowTLS 2</SelectItem>
                  <SelectItem value="3">ShadowTLS 3</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
          {(value.type === "shadow-tls" || value.type === "restls") && (
            <>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor={id + "-password"}>
                  {t("ssPlugin.password")}
                </Label>
                <Input
                  id={id + "-password"}
                  type="password"
                  autoComplete="new-password"
                  disabled={disabled}
                  maxLength={512}
                  required={!credential?.preserve}
                  value={credential?.value ?? ""}
                  aria-invalid={!!credential?.error}
                  aria-describedby={
                    id +
                    "-password-hint" +
                    (credential?.error ? " " + id + "-password-error" : "")
                  }
                  onChange={(e) => credential?.onChange(e.target.value)}
                />
                <p
                  id={id + "-password-hint"}
                  className="text-sm text-muted-foreground"
                >
                  {t(
                    credential?.preserve
                      ? "ssPlugin.keepPassword"
                      : "ssPlugin.newPassword",
                  )}
                </p>
                <FieldError
                  invalid={credential?.error}
                  id={id + "-password-error"}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id + "-fingerprint"}>
                  {t("ssPlugin.fingerprint")}
                </Label>
                <Select
                  value={value.client_fingerprint ?? "default"}
                  disabled={disabled}
                  onValueChange={(raw) => {
                    if (
                      raw === "default" ||
                      raw === "chrome" ||
                      raw === "firefox" ||
                      raw === "safari" ||
                      raw === "ios"
                    )
                      onChange({
                        ...value,
                        client_fingerprint: raw === "default" ? undefined : raw,
                      });
                  }}
                >
                  <SelectTrigger className="w-full" id={id + "-fingerprint"}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">
                      {t("ssPlugin.defaultFingerprint")}
                    </SelectItem>
                    {["chrome", "firefox", "safari", "ios"].map((browser) => (
                      <SelectItem value={browser} key={browser}>
                        {browser}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {value.type === "restls" && (
                <div className="grid gap-2 sm:col-span-2">
                  <Label htmlFor={id + "-script"}>
                    {t("ssPlugin.restlsScript")}
                  </Label>
                  <Input
                    id={id + "-script"}
                    disabled={disabled}
                    value={value.restls_script}
                    maxLength={4096}
                    required
                    onChange={(e) =>
                      onChange({ ...value, restls_script: e.target.value })
                    }
                  />
                </div>
              )}
            </>
          )}
          {value.type === "v2ray-plugin" && (
            <>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor={id + "-path"}>{t("ssPlugin.path")}</Label>
                <Input
                  id={id + "-path"}
                  value={value.path}
                  required
                  maxLength={2048}
                  disabled={disabled}
                  onChange={(e) => onChange({ ...value, path: e.target.value })}
                />
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id={id + "-tls"}
                  checked={value.tls}
                  disabled={disabled}
                  onCheckedChange={(tls) =>
                    onChange({ ...value, tls: tls === true })
                  }
                />
                <Label htmlFor={id + "-tls"} className="m-0!">
                  {t("ssPlugin.tls")}
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id={id + "-mux"}
                  checked={value.mux}
                  disabled={disabled}
                  onCheckedChange={(mux) =>
                    onChange({ ...value, mux: mux === true })
                  }
                />
                <Label htmlFor={id + "-mux"} className="m-0!">
                  {t("ssPlugin.mux")}
                </Label>
              </div>
            </>
          )}
          <p className="text-sm text-muted-foreground sm:col-span-2">
            {t(
              value.type === "obfs"
                ? "ssPlugin.obfsHint"
                : value.type === "v2ray-plugin"
                  ? "ssPlugin.wsHint"
                  : "ssPlugin.authHint",
            )}
          </p>
        </>
      )}
    </div>
  );
}

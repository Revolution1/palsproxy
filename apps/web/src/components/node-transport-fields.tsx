import { XHTTPExtraFields } from "./xhttp-extra-fields";
import type { XHTTPExtra } from "@palsproxy/contracts";
import {
  grpcServiceNameSchema,
  grpcClientServiceNameSchema,
} from "@palsproxy/contracts";
import { useId, useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { FieldError } from "./form-feedback";
import { Textarea } from "./ui/textarea";
import {
  effectiveH2Hosts,
  h2HostsSchema,
  type H2HostSettings,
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
import { HelpTip } from "./help-tip";

type Transport = {
  network?: "tcp" | "ws" | "grpc" | "httpupgrade" | "xhttp" | "h2";
  h2_path?: string;
  h2_host?: string;
  h2_hosts?: string[];
  protocol?: string;
  xhttp_extra?: XHTTPExtra;
  xhttp_path?: string;
  xhttp_host?: string;
  xhttp_mode?: "auto" | "stream-one" | "stream-up" | "packet-up";
  httpupgrade_path?: string;
  httpupgrade_host?: string;
  grpc_service_name?: string;
  ws_path?: string;
  ws_host?: string;
  flow?: string;
};
/** Shared connection fields for manual sources and managed nodes. */
export function NodeTransportFields<T extends Transport>({
  value,
  onChange,
  disabled = false,
  managed = false,
  extraConfigured = false,
}: {
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  managed?: boolean;
  extraConfigured?: boolean;
}) {
  const { t } = useTranslation(),
    id = useId();
  const invalidService = !(
    managed ? grpcServiceNameSchema : grpcClientServiceNameSchema
  ).safeParse(value.grpc_service_name ?? "GunService").success;
  return (
    <fieldset disabled={disabled} className="grid min-w-0 gap-4">
      <div className="space-y-2">
        <div className="flex items-center gap-1">
          <Label htmlFor={id + "network"}>{t("nodeTransport.network")}</Label>
          <HelpTip label={t("nodeTransport.network")}>
            {t("nodeTransport.hint")}
          </HelpTip>
        </div>
        <Select
          value={value.network ?? "tcp"}
          disabled={disabled}
          onValueChange={(network) => {
            if (
              network !== "tcp" &&
              network !== "ws" &&
              network !== "grpc" &&
              network !== "httpupgrade" &&
              network !== "xhttp" &&
              network !== "h2"
            )
              return;
            const {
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
              ...rest
            } = value;
            onChange({
              ...rest,
              network,
              ...(network === "h2"
                ? {
                    h2_path: h2_path ?? "/",
                    ...(h2_hosts ? { h2_hosts } : h2_host ? { h2_host } : {}),
                  }
                : {}),
              ...(network === "xhttp"
                ? {
                    xhttp_path: xhttp_path ?? "/",
                    xhttp_host: xhttp_host ?? "",
                    xhttp_mode: xhttp_mode ?? "auto",
                    xhttp_extra: value.network === "xhttp" ? xhttp_extra : {},
                  }
                : {}),
              ...(network === "httpupgrade"
                ? {
                    httpupgrade_path: httpupgrade_path ?? "/",
                    httpupgrade_host: httpupgrade_host ?? "",
                  }
                : {}),
              ...(network === "grpc"
                ? { grpc_service_name: grpc_service_name ?? "GunService" }
                : {}),
              ...(network === "ws"
                ? { ws_path: ws_path ?? "/", ws_host: ws_host ?? "" }
                : {}),
            } as T);
          }}
        >
          <SelectTrigger className="w-full" id={id + "network"}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="tcp">TCP</SelectItem>
            <SelectItem value="ws" disabled={!!value.flow}>
              WebSocket
            </SelectItem>
            <SelectItem value="grpc" disabled={!!value.flow}>
              gRPC
            </SelectItem>
            <SelectItem value="httpupgrade" disabled={!!value.flow}>
              HTTPUpgrade
            </SelectItem>
            <SelectItem value="h2" disabled={!!value.flow}>
              HTTP/2
            </SelectItem>
            <SelectItem value="xhttp" disabled={!!value.flow}>
              XHTTP
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      {value.network === "ws" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor={id + "path"}>{t("nodeTransport.path")}</Label>
            <Input
              id={id + "path"}
              value={value.ws_path ?? "/"}
              maxLength={2048}
              onChange={(e) => onChange({ ...value, ws_path: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={id + "host"}>{t("nodeTransport.host")}</Label>
            <Input
              id={id + "host"}
              value={value.ws_host ?? ""}
              maxLength={253}
              onChange={(e) => onChange({ ...value, ws_host: e.target.value })}
            />
          </div>
        </div>
      )}
      {value.network === "httpupgrade" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor={id + "upgrade-path"}>
              {t("nodeTransport.upgradePath")}
            </Label>
            <Input
              id={id + "upgrade-path"}
              value={value.httpupgrade_path ?? "/"}
              maxLength={2048}
              onChange={(e) =>
                onChange({ ...value, httpupgrade_path: e.target.value })
              }
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={id + "upgrade-host"}>
              {t("nodeTransport.upgradeHost")}
            </Label>
            <Input
              id={id + "upgrade-host"}
              value={value.httpupgrade_host ?? ""}
              maxLength={253}
              onChange={(e) =>
                onChange({ ...value, httpupgrade_host: e.target.value })
              }
            />
          </div>
        </div>
      )}
      {value.network === "xhttp" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor={id + "xhttp-path"}>
              {t("nodeTransport.xhttpPath")}
            </Label>
            <Input
              id={id + "xhttp-path"}
              value={value.xhttp_path ?? "/"}
              maxLength={2048}
              onChange={(e) =>
                onChange({ ...value, xhttp_path: e.target.value })
              }
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={id + "xhttp-host"}>
              {t("nodeTransport.xhttpHost")}
            </Label>
            <Input
              id={id + "xhttp-host"}
              value={value.xhttp_host ?? ""}
              maxLength={253}
              onChange={(e) =>
                onChange({ ...value, xhttp_host: e.target.value })
              }
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={id + "xhttp-mode"}>
              {t("nodeTransport.xhttpMode")}
            </Label>
            <Select
              value={value.xhttp_mode ?? "auto"}
              onValueChange={(mode) => {
                if (
                  mode === "auto" ||
                  mode === "stream-one" ||
                  mode === "stream-up" ||
                  mode === "packet-up"
                )
                  onChange({ ...value, xhttp_mode: mode });
              }}
            >
              <SelectTrigger className="w-full" id={id + "xhttp-mode"}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["auto", "stream-one", "stream-up", "packet-up"].map(
                  (mode) => (
                    <SelectItem key={mode} value={mode}>
                      {mode}
                    </SelectItem>
                  ),
                )}
              </SelectContent>
            </Select>
          </div>
          <XHTTPExtraFields
            value={value.xhttp_extra}
            configured={extraConfigured}
            mode={value.xhttp_mode}
            disabled={disabled}
            onChange={(xhttp_extra) => onChange({ ...value, xhttp_extra })}
          />
          <p className="text-sm text-muted-foreground sm:col-span-2">
            {t("nodeTransport.xhttpHint")}
          </p>
        </div>
      )}
      {value.network === "h2" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor={id + "h2-path"}>{t("nodeTransport.h2Path")}</Label>
            <Input
              id={id + "h2-path"}
              value={value.h2_path ?? "/"}
              maxLength={2048}
              onChange={(e) => onChange({ ...value, h2_path: e.target.value })}
            />
          </div>
          <H2HostsField
            id={id + "h2-host"}
            value={value}
            disabled={disabled}
            onChange={(hosts) => {
              const { h2_host, h2_hosts, ...rest } = value;
              onChange({
                ...rest,
                ...(hosts.length > 1
                  ? { h2_hosts: hosts }
                  : hosts.length === 1
                    ? { h2_host: hosts[0] }
                    : {}),
              } as T);
            }}
          />
          <p className="text-sm text-muted-foreground sm:col-span-2">
            {t("nodeTransport.h2Hint")}
          </p>
        </div>
      )}
      {value.network === "grpc" && (
        <div className="space-y-2">
          <Label htmlFor={id + "service"}>{t("nodeTransport.service")}</Label>
          <Input
            id={id + "service"}
            value={value.grpc_service_name ?? "GunService"}
            maxLength={2048}
            aria-invalid={invalidService}
            aria-describedby={
              id +
              "service-hint" +
              (invalidService ? " " + id + "service-error" : "")
            }
            onChange={(e) =>
              onChange({ ...value, grpc_service_name: e.target.value })
            }
          />
          <FieldError id={id + "service-error"} invalid={invalidService} />
          <p id={id + "service-hint"} className="text-sm text-muted-foreground">
            {t(
              managed
                ? "nodeTransport.grpcServerHint"
                : "nodeTransport.grpcClientHint",
            )}
          </p>
        </div>
      )}
      {!!value.flow && (
        <p className="text-sm text-muted-foreground">
          {t("nodeTransport.vision")}
        </p>
      )}
    </fieldset>
  );
}

const hostLines = (text: string) =>
  text
    .split("\n")
    .map((host) => host.trim())
    .filter(Boolean);
/** Preserve in-progress newlines while publishing normalized values to the parent draft. */
function H2HostsField({
  id,
  value,
  onChange,
  disabled,
}: {
  id: string;
  value: H2HostSettings;
  onChange: (value: string[]) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation(),
    hosts = effectiveH2Hosts(value),
    serialized = JSON.stringify(hosts);
  const invalid = hosts.length > 0 && !h2HostsSchema.safeParse(hosts).success;
  const [text, setText] = useState(() => hosts.join("\n"));
  useEffect(() => {
    const next = JSON.parse(serialized) as string[];
    setText((current) =>
      JSON.stringify(hostLines(current)) === serialized
        ? current
        : next.join("\n"),
    );
  }, [serialized]);
  return (
    <div className="space-y-2 sm:col-span-2">
      <Label htmlFor={id}>{t("nodeTransport.h2Host")}</Label>
      <Textarea
        id={id}
        value={text}
        aria-invalid={invalid}
        disabled={disabled}
        rows={3}
        maxLength={4096}
        spellCheck={false}
        onChange={(event) => {
          setText(event.target.value);
          onChange(hostLines(event.target.value));
        }}
      />
      <FieldError invalid={invalid} />
      <p className="text-sm text-muted-foreground">
        {t("nodeTransport.h2HostsHint")}
      </p>
    </div>
  );
}

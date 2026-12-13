import {ShadowsocksPluginFields} from "../../components/shadowsocks-plugin-fields";
import {TuicFields} from "../../components/tuic-fields";
import {MultiplexFields} from "../../components/multiplex-fields";
import {ECHClientField} from "../../components/ech-fields";
import {VlessClientEncryptionField} from '../../components/vless-encryption-fields';
import { NaiveFields } from "../../components/naive-fields";
import {HelpTip} from "../../components/help-tip";
import {MieruFields} from "../../components/mieru-fields";
import {TransportSecurityField} from "../../components/transport-security-field";
import {RealityClientFields} from "../../components/reality-client-fields";
import {PortHoppingFields} from "../../components/port-hopping-fields";
import {ObfuscationFields} from "../../components/obfuscation-fields";
import {BandwidthFields} from "../../components/bandwidth-fields";
import {sourceShadowsocksCipherSchema,shadowsocksKeySize} from "@palsproxy/contracts";
import {NodeTransportFields} from "../../components/node-transport-fields";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ManualNodeEdit } from "@palsproxy/contracts";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { SelectField, CheckField } from "../../components/fields";
import { FieldError } from "../../components/form-feedback";

export function NodeConnectionFields({
  value,
  onChange,
  disabled = false,
  preservePassword = false,
  xhttpExtraConfigured = false,
  pluginPasswordConfigured = false,
  errors = {},
}: {
  value: ManualNodeEdit;
  onChange: (value: ManualNodeEdit) => void;
  disabled?: boolean;
  preservePassword?: boolean;
  xhttpExtraConfigured?: boolean;
  pluginPasswordConfigured?: boolean;
  errors?: Record<string, unknown>;
}) {
  const { t } = useTranslation(),
    prefix = useId();
  const [initialPluginType]=useState(value.protocol==="ss"?value.plugin?.type:undefined);
  const [proxyAuth,setProxyAuth]=useState(value.protocol==="http"||value.protocol==="socks"?!!value.username:true);
  const field = (key: string) => ({
    id: prefix + key,
    "aria-invalid": !!errors[key],
    "aria-describedby": errors[key] ? prefix + key + "-error" : undefined,
  });
  const error = (key: string) => (
    <FieldError invalid={errors[key]} id={prefix + key + "-error"} />
  );
  return (
    <fieldset disabled={disabled} className="source-form-fields grid gap-4">
      {(value.protocol==="http"||value.protocol==="socks")&&<Label className="checkbox-label"><CheckField checked={proxyAuth} disabled={disabled} onChange={e=>{setProxyAuth(e.target.checked);if(!e.target.checked)onChange({...value,username:"",password:""});}}/>{t("httpNode.authentication")}</Label>}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor={prefix + "name"}>{t("sources.nodeName")}</Label>
          <Input
            {...field("name")}
            required
            maxLength={80}
            value={value.name}
            onChange={(e) => onChange({ ...value, name: e.target.value })}
          />
          {error("name")}
        </div>
        <div className="grid gap-2">
          <Label htmlFor={prefix + "protocol"}>{t("sources.protocol")}</Label>
          <SelectField
            {...field("protocol")}
            disabled={disabled}
            value={value.protocol}
            onChange={(e) => {
              setProxyAuth(true);
              const { name, server, port, password, udp } = value,
                base = { name, server, port, password, udp };
              onChange(
                e.target.value === "naive" ? {...base,protocol:"naive",username:"",sni:server,udp:false} : e.target.value === "mieru" ? {...base,protocol:"mieru",username:"",transport:"tcp"} : e.target.value === "hysteria" ? {...base,protocol:"hysteria",sni:server,alpn:["hysteria"],up_mbps:100,down_mbps:100} : e.target.value === "hysteria2" ? {...base,protocol:"hysteria2",obfs_enabled:false,sni:server,alpn:[]} : e.target.value === "tuic" ? {...base,protocol:"tuic",uuid:"",sni:server,alpn:["h3"],congestion_control:"cubic"} : e.target.value === "anytls" ? {...base,protocol:"anytls",sni:server,alpn:[]} : e.target.value === "socks" ? {...base,protocol:"socks",username:"",tls:false} : e.target.value === "http" ? {...base,protocol:"http",username:"",tls:true,udp:false,sni:server} : e.target.value === "ss"
                  ? { ...base, protocol: "ss", cipher: "aes-128-gcm" }
                  : e.target.value === "vless" ? {...base,protocol:"vless",flow:"",sni:server,alpn:[]} : e.target.value === "vmess" ? {...base,protocol:"vmess",security:"auto",sni:server,alpn:[]} : { ...base, protocol: "trojan", sni: server, alpn: [] },
              );
            }}
          >
            <option value="hysteria">Hysteria</option><option value="hysteria2">Hysteria2</option><option value="tuic">TUIC</option><option value="anytls">AnyTLS</option>
            <option value="socks">SOCKS5</option>
            <option value="http">HTTP</option>
            <option value="ss">Shadowsocks</option>
            <option value="trojan">Trojan</option>
 <option value="naive">Naive · TLS</option><option value="mieru">Mieru</option><option value="vmess">VMess</option><option value="vless">VLESS</option>
          </SelectField>
          {error("protocol")}
        </div>
        <div className="grid gap-2">
          <Label htmlFor={prefix + "server"}>{t("sources.server")}</Label>
          <Input
            {...field("server")}
            required
            maxLength={253}
            autoComplete="off"
            value={value.server}
            onChange={(e) => onChange({ ...value, server: e.target.value })}
          />
          {error("server")}
        </div>
        <div className="grid gap-2">
          <Label htmlFor={prefix + "port"}>{t("sources.port")}</Label>
          <Input
            {...field("port")}
            disabled={disabled || (value.protocol==="mieru" && !!value.port_range)}
            type="number"
            min={1}
            max={65535}
            required
            value={value.port || ""}
            onChange={(e) =>
              onChange({ ...value, port: Number(e.target.value) })
            }
          />
          {error("port")}
        </div>
        <div className="grid gap-2">
          <Label htmlFor={prefix + "password"}>{(value.protocol === "vmess" || value.protocol === "vless") ? "UUID" : t("sources.password")}</Label>
          <Input
            {...field("password")}
            type="password"
            autoComplete="new-password"
            required={!preservePassword&&proxyAuth}
            disabled={disabled||((value.protocol==="http"||value.protocol==="socks")&&!proxyAuth)}
            maxLength={512}
            value={value.password ?? ""}
            onChange={(e) =>
              onChange({ ...value, password: e.target.value || undefined })
            }
          />
          {preservePassword && proxyAuth && (
            <p className="hint">{t("sourceNodes.keepPassword")}</p>
          )}
          {value.protocol==="ss"&&shadowsocksKeySize(value.cipher)>0&&<p className="hint">{t(value.cipher==="2022-blake3-chacha20-poly1305"?"ss2022.singleKeyHint":"ss2022.keyHint",{bytes:shadowsocksKeySize(value.cipher)})}</p>}
          {error("password")}
        </div>
        {value.protocol === "ss" ? (
          <div className="grid gap-2">
            <Label htmlFor={prefix + "cipher"}>{t("sources.cipher")}</Label>
            <SelectField
              {...field("cipher")}
              value={value.cipher}
              disabled={disabled}
              onChange={(e) =>
                onChange({
                  ...value,
                  cipher: e.target.value as Extract<
                    ManualNodeEdit,
                    { protocol: "ss" }
                  >["cipher"],
                })
              }
            >
              {sourceShadowsocksCipherSchema.options.map(
                (c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ),
              )}
            </SelectField>
            {error("cipher")}
          </div>
        ) : (!(value.protocol==="vmess"&&value.tls===false) && !(value.protocol==="vless"&&value.security==="none") && value.protocol !== "mieru" && value.protocol !== "socks" && (value.protocol !== "http" || value.tls)) && (
          <div className="grid gap-2">
            <Label htmlFor={prefix + "sni"}>{t("sources.sni")}</Label>
            <Input
              {...field("sni")}
              required
              maxLength={253}
              value={value.sni ?? ""}
              onChange={(e) => onChange({ ...value, sni: e.target.value })}
            />
            {error("sni")}
          </div>
        )}
      </div>
      {value.protocol === "ss" && <ShadowsocksPluginFields value={value.plugin} server={value.server} disabled={disabled} errors={errors.plugin as Record<string,unknown>|undefined} credential={{value:value.plugin_password??"",preserve:pluginPasswordConfigured&&value.plugin?.type===initialPluginType,onChange:plugin_password=>onChange({...value,plugin_password:plugin_password||undefined}),error:errors.plugin_password}} onChange={plugin=>{const {plugin_password,...rest}=value;onChange({...rest,plugin,...(plugin?.type===value.plugin?.type?{plugin_password}:{})});}}/> }
      {(value.protocol === "http" || value.protocol === "socks") && <>
        <div className="grid gap-2"><Label htmlFor={prefix+"username"}>{t("httpNode.username")}</Label><Input {...field("username")} disabled={disabled||!proxyAuth} autoComplete="off" maxLength={value.protocol==="socks"?255:128} value={value.username} onChange={e=>onChange({...value,username:e.target.value})}/>{error("username")}</div>
        <Label className="checkbox-label"><CheckField checked={value.tls} disabled={disabled} onChange={e=>{if(value.protocol==="socks"){onChange({...value,tls:e.target.checked});return;}const {sni,...rest}=value;onChange({...rest,tls:e.target.checked,...(e.target.checked?{sni:sni||value.server}:{})});}}/>{t("httpNode.tls")}</Label>
      </>}
      {(value.protocol === "mieru" || value.protocol === "naive") && <>
 <div className="space-y-2"><Label htmlFor={prefix+"username"}>{t("httpNode.username")}</Label><Input {...field("username")} value={value.username} required maxLength={255} onChange={event=>onChange({...value,username:event.target.value})}/>{error("username")}</div>
 {value.protocol === "mieru" && <MieruFields value={value} client disabled={disabled} onChange={next=>{const first=Number(next.port_range?.split("-")[0]);const {traffic_pattern,...rest}=value;onChange({...rest,...next,port:next.port_range&&Number.isInteger(first)&&first>=1&&first<=65535?first:value.port});}}/>}
 </>}
      {value.protocol === "naive" && <NaiveFields udp={value.udp} onUDPChange={udp => onChange({...value, udp})} quic={value.quic} disabled={disabled} onChange={quic => onChange({...value, quic})} />}
      {value.protocol === "vmess" && <TransportSecurityField plaintext={value.tls===false} disabled={disabled} onChange={plaintext=>{const {sni,alpn,tls,ech_config_list,ech_dns,...rest}=value;onChange({...rest,alpn:[],...(plaintext?{tls:false}:{ech_config_list,ech_dns,sni:sni||value.server})});}}/>}
      {(value.protocol === "vless" || value.protocol==="trojan") && <RealityClientFields value={value} onChange={onChange} disabled={disabled} errors={errors}/>}
      {!((value.protocol === "vless" || value.protocol === "trojan") && value.security === "reality") && value.protocol !== "naive" && value.protocol !== "mieru" && value.protocol !== "ss" && value.protocol !== "http" && value.protocol !== "socks" && value.protocol !== "anytls" && value.protocol !== "hysteria" && value.protocol !== "hysteria2" && value.protocol !== "tuic" && <NodeTransportFields extraConfigured={xhttpExtraConfigured} value={value} onChange={onChange} disabled={disabled}/> }
      {value.protocol === "hysteria" && <BandwidthFields disabled={disabled} value={{upload:value.up_mbps,download:value.down_mbps}} onChange={next=>onChange({...value,up_mbps:next.upload,down_mbps:next.download})}/>}
      {(value.protocol === "hysteria" || value.protocol === "hysteria2") && <ObfuscationFields method={value.protocol==="hysteria"?"xplus":"salamander"} enabled={value.obfs_enabled??false} disabled={disabled} onEnabledChange={enabled=>onChange({...value,obfs_enabled:enabled,obfs_password:enabled?value.obfs_password:undefined})} credential={{value:value.obfs_password??"",onChange:password=>onChange({...value,obfs_password:password||undefined}),preserve:preservePassword,error:errors.obfs_password}}/>}
      {(value.protocol === "hysteria" || value.protocol === "hysteria2") && <PortHoppingFields protocol={value.protocol} value={value} disabled={disabled} error={errors.ports} onChange={next=>onChange({...value,...next})}/>}
      {value.protocol === "tuic" && <div className="grid gap-2"><Label htmlFor={prefix+"uuid"}>UUID</Label><Input {...field("uuid")} autoComplete="off" type="password" required={!preservePassword} value={value.uuid??""} onChange={event=>onChange({...value,uuid:event.target.value||undefined})}/>{error("uuid")}{preservePassword&&<p className="text-sm text-muted-foreground">{t("quicNode.uuidHint")}</p>}</div>}
      {value.protocol === "tuic" && <TuicFields value={value} disabled={disabled} errors={errors} onChange={next=>onChange({...value,...next})}/> }
      {value.protocol === "vless" && <div className="space-y-2"><Label htmlFor={prefix+"flow"}>Flow</Label><SelectField {...field("flow")} disabled={disabled} value={value.flow || "none"} onChange={e=>{const flow=e.target.value;if(flow==="none"||flow==="xtls-rprx-vision")onChange({...value,flow:flow==="none"?"":flow});}}><option value="none">{t("nodes.flowDefault")}</option><option value="xtls-rprx-vision" disabled={value.security==='none'||(value.network!==undefined&&value.network!=='tcp')}>Vision</option></SelectField></div>}
      {(value.protocol==="trojan"||value.protocol==="vmess"||value.protocol==="vless") && <MultiplexFields value={value.multiplex} disabled={disabled} onChange={multiplex=>onChange({...value,multiplex})}/> }
      {(value.protocol==="trojan"||value.protocol==="vmess"||value.protocol==="vless") && (value.protocol!=="vmess"||value.tls!==false) && (value.protocol==="vmess"||(value.security!=="none"&&value.security!=="reality")) && <ECHClientField value={value.ech_config_list} dns={value.ech_dns} disabled={disabled} error={errors.ech_config_list ?? errors.ech_dns} onChange={(ech_config_list,ech_dns)=>onChange({...value,ech_config_list,ech_dns})}/> }
      {value.protocol==='vless'&&<VlessClientEncryptionField value={value.encryption} disabled={disabled} error={errors.encryption} onChange={encryption=>onChange({...value,encryption})}/>}
      {value.protocol === "vmess" && <div className="grid gap-2">
        <Label htmlFor={prefix + "security"}>{t("nodes.cipher")}</Label>
        <SelectField {...field("security")} disabled={disabled} value={value.security} onChange={event=>{
          const security=event.target.value;if(security==="auto"||security==="aes-128-gcm"||security==="chacha20-poly1305")onChange({...value,security});
        }}>{["auto","aes-128-gcm","chacha20-poly1305"].map(security=><option key={security} value={security}>{security}</option>)}</SelectField>
      </div>}
      {!(value.protocol==="vmess"&&value.tls===false) && !(value.protocol==="vless"&&value.security==="none") && value.protocol !== "tuic" && value.protocol !== "naive" && value.protocol !== "mieru" && value.protocol !== "ss" && value.protocol !== "http" && value.protocol !== "socks" && (
        <div className="grid gap-2">
          <Label>ALPN</Label>
          <div className="flex flex-wrap gap-4">
            {(value.protocol === "hysteria" ? ["hysteria"] as const : value.protocol === "hysteria2" ? ["h3"] as const : ["h2", "http/1.1"] as const).map((alpn) => (
              <Label className="checkbox-label min-h-9 items-center gap-2" key={alpn}>
                <CheckField
                  checked={value.alpn.some(item=>item===alpn)}
                  disabled={disabled}
                  onChange={(e) => {
                    const selected = e.target.checked ? [...value.alpn, alpn] : value.alpn.filter(v=>v!==alpn);
                    if(value.protocol === "hysteria" || value.protocol === "anytls" || value.protocol === "hysteria2") onChange({...value,alpn:selected});
                    else onChange({...value,alpn:selected.filter((item):item is "h2"|"http/1.1"=>item==="h2"||item==="http/1.1")});
                  }}
                />
                {alpn}
              </Label>
            ))}
          </div>
          {error("alpn")}
        </div>
      )}
      {value.protocol !== "naive" && <div className="flex items-center gap-1"><Label className="checkbox-label min-h-9 items-center gap-2">
        <CheckField
          disabled={disabled || value.protocol==="http"}
          checked={value.udp}
          onChange={(e) => {if(value.protocol!=="http")onChange({ ...value, udp: e.target.checked });}}
        />
        {t("sources.udp")}
      </Label>{value.protocol === "mieru" && <HelpTip label={t("sources.udp")}>{t("mieru.udpHint")}</HelpTip>}</div>}
    </fieldset>
  );
}

import {TuicFields} from "../../components/tuic-fields";
import {MultiplexFields} from "../../components/multiplex-fields";
import {ECHServerFields} from "../../components/ech-fields";
import {VlessServerEncryptionFields} from '../../components/vless-encryption-fields';
import {ManagedPortRangeFields} from "../../components/managed-port-range-fields";
import { NaiveFields } from "../../components/naive-fields";
import {MieruFields} from "../../components/mieru-fields";
import {TransportSecurityField} from "../../components/transport-security-field";
import {RealityServerFields} from "../../components/reality-server-fields";
import {PortHoppingFields} from "../../components/port-hopping-fields";
import {ObfuscationFields} from "../../components/obfuscation-fields";
import {BandwidthFields} from "../../components/bandwidth-fields";
import {Collapsible,CollapsibleTrigger,CollapsibleContent} from "../../components/ui/collapsible";
import {Textarea} from "../../components/ui/textarea";
import {shadowsocksCipherSchema,shadowsocksKeySize} from "@palsproxy/contracts";
import {usesManagedTLS} from "@palsproxy/contracts";
import {NodeTransportFields} from "../../components/node-transport-fields";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../components/ui/select";
import { Checkbox } from "../../components/ui/checkbox";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  nodeArchiveImpactSchema,
  nodesResponseSchema,
  nodeSummarySchema,
  nodeCreatedSchema,
  nodeUpdatedSchema,
  nodeProvisionSchema,
  nodeProvisionUpdateSchema,
  okSchema,
  z,
} from "@palsproxy/contracts";
import { useUnsavedChanges } from "../../components/unsaved-changes";
import { useCircleCommand, useCircleQuery } from "../circle/hooks";
import { Feedback, QueryView } from "../circle/common";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
type Node = z.infer<typeof nodeSummarySchema>;
type Snapshot = z.infer<typeof nodesResponseSchema>;
export function NodeArchive({
  machineId,
  snapshot,
  node,
  close,
}: {
  machineId: string;
  snapshot: Snapshot;
  node: Node;
  close: () => void;
}) {
  const { t } = useTranslation(),
    mutation = useCircleCommand(okSchema),
    [retained, setRetained] = useState(false),
    impact = useCircleQuery(
      `/machines/${machineId}/nodes/${node.node_id}/archive-impact`,
      nodeArchiveImpactSchema,
    );
  const data = impact.data,
    current =
      !!data &&
      !impact.isError &&
      !impact.isFetching &&
      data.node_revision === node.revision &&
      data.machine_revision === snapshot.machine_revision;
  const ready =
    current && data.can_archive && (!data.retained_dns_records || retained);
  return (
    <Modal
      open
      title={t("nodes.archiveTitle", { name: node.name })}
      description={t("nodes.archiveHint")}
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) close();
      }}
    >
      <QueryView query={impact}>
        {data && !impact.isError && !impact.isFetching && (
          <div className="flex flex-col gap-3 text-sm">
            <p>{t("nodeArchiveImpact.affectedMembers", { count: data.affected_member_count })}</p>
            {!!data.affected_members.length && (
              <ul className="list-disc space-y-1 break-words pl-5">
                {data.affected_members.map((member) => <li key={member.id}>{member.display_name}</li>)}
              </ul>
            )}
            {data.affected_member_count > data.affected_members.length && (
              <p className="text-muted-foreground">
                {t("sourceLifecycle.moreAffected", { count: data.affected_member_count - data.affected_members.length })}
              </p>
            )}
            {!current && <p>{t("nodeArchiveImpact.changed")}</p>}
            {data.dns_operation_pending && (
              <>
                <p>{t("nodeArchiveImpact.pending")}</p>
                <a
                  className="underline underline-offset-4"
                  href={`#/machines/${machineId}/nodes/${node.node_id}?tab=connection`}
                  onClick={close}
                >
                  {t("nodeArchiveImpact.resolve")}
                </a>
              </>
            )}
            {data.retained_dns_records > 0 && (
              <>
                <p>
                  {t("nodeArchiveImpact.retained", {
                    count: data.retained_dns_records,
                  })}
                </p>
                <Label className="checkbox-label">
                  <Checkbox
                    checked={retained}
                    onCheckedChange={(value) => setRetained(value === true)}
                    disabled={mutation.isPending}
                  />
                  <span>{t("nodeArchiveImpact.acknowledge")}</span>
                </Label>
              </>
            )}
            {current && !data.can_archive && !data.dns_operation_pending && (
              <p>{t("nodeArchiveImpact.unavailable")}</p>
            )}
          </div>
        )}
      </QueryView>
      <Feedback error={mutation.error} />
      <div className="flex gap-2">
        <Button variant="outline" disabled={mutation.isPending} onClick={close}>
          {t("machines.cancel")}
        </Button>
        <Button
          variant="destructive"
          disabled={mutation.isPending || !ready}
          onClick={() =>
            mutation.mutate(
              {
                path:
                  "/machines/" +
                  machineId +
                  "/nodes/" +
                  node.node_id +
                  "/archive",
                revision: snapshot.machine_revision,
                input: {
                  node_revision: node.revision,
                  retain_dns_records: retained,
                },
              },
              { onSuccess: close, onError:()=>void impact.refetch() },
            )
          }
        >
          {t("nodes.archive")}
        </Button>
      </div>
    </Modal>
  );
}
export function NodeEditor({
  machineId,
  machineName,
  observedIP,
  snapshot,
  node,
  close,
}: {
  machineId: string;
  machineName: string;
  observedIP?: string;
  snapshot: Snapshot;
  node?: Node;
  close: () => void;
}) {
  const { t } = useTranslation(),
    mutation = useCircleCommand(
      z.union([nodeCreatedSchema, nodeUpdatedSchema]),
    );
  const [invalid, setInvalid] = useState(false);
  const [name, setName] = useState(node?.name ?? "");
  const [initialIP] = useState(() => !node && snapshot.site_dns_template ? observedIP : undefined);
  const [settings, setSettings] = useState(
    node?.settings ?? {
      protocol: "trojan" as const,
      listen: "0.0.0.0",
      port: 443,
      server: initialIP ?? "",
      server_port: 443,
      server_name: "",
      certificate_ref: "main",
    },
  );
  const [baseline] = useState(() => JSON.stringify({ name, settings }));
  const guard = useUnsavedChanges(
    JSON.stringify({ name, settings }) !== baseline,
  );
  const fields = [
    "listen",
    "port",
    "server",
    "server_port",
    ...(usesManagedTLS(settings) ? (node?.site_dns || (!node && snapshot.site_dns_template) ? ["certificate_ref"] as const : ["server_name", "certificate_ref"] as const) : []),
  ] as const;
  return (
    <Modal
      open
      title={t(node ? "nodes.edit" : "nodes.add")}
      description={t("nodeDetail.parent", { name: machineName }) + " · " + t("nodes.editorHint")}
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) guard.discard(close);
      }}
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          const input = {
            name,
            settings:{...(settings.protocol === "anytls" ? {...settings,padding_scheme:settings.padding_scheme.map(line=>line.trim()).filter(Boolean)} : settings),...(!node && snapshot.site_dns_template && usesManagedTLS(settings) ? {server_name:settings.server} : {})},
            ...(node ? { node_revision: node.revision } : {}),
          };
          const parsed = (
            node ? nodeProvisionUpdateSchema : nodeProvisionSchema
          ).safeParse(input);
          setInvalid(!parsed.success);
          if (!parsed.success) return;
          mutation.mutate(
            {
              path:
                "/machines/" +
                machineId +
                "/nodes" +
                (node ? "/" + node.node_id : ""),
              method: node ? "PUT" : "POST",
              revision: snapshot.machine_revision,
              input: parsed.data,
            },
            { onSuccess: () => guard.saved(close) },
          );
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="node-name">{t("nodes.name")}</Label>
          <Input
            id="node-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            required
            disabled={mutation.isPending}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="node-protocol">{t("nodes.protocol")}</Label>
          <Select value={settings.protocol} disabled={mutation.isPending || !!node} onValueChange={(value) => {
            const common={listen:settings.listen,port:settings.port,server:settings.server,server_port:settings.server_port};
            setSettings(value === "naive" ? {...common,protocol:"naive",server_name:"",certificate_ref:"main"} : value === "mieru" ? {...common,protocol:"mieru",transport:"tcp"} : value === "hysteria" ? {...common,protocol:"hysteria",server_name:"",certificate_ref:"main",send_bps:12500000,receive_bps:12500000} : value === "hysteria2" ? {...common,protocol:"hysteria2",obfs_enabled:false,server_name:"",certificate_ref:"main",send_bps:0,receive_bps:0,ignore_client_bandwidth:true} : value === "tuic" ? {...common,protocol:"tuic",server_name:"",certificate_ref:"main",congestion_control:"cubic"} : value === "anytls" ? {...common,protocol:"anytls",server_name:"",certificate_ref:"main",padding_scheme:[]} : (value === "http" || value === "socks") ? {...common,protocol:value,tls_enabled:true,server_name:value==="socks"?settings.server:"",certificate_ref:"main"} : value === "shadowsocks" ? {...common,protocol:"shadowsocks",cipher:"aes-256-gcm"} : value === "vless" ? {...common,protocol:"vless",flow:"",server_name:"",certificate_ref:"main"} : {...common,protocol:value === "vmess" ? "vmess" : "trojan",server_name:"",certificate_ref:"main"});
          }}>
            <SelectTrigger className="w-full" id="node-protocol"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="naive">Naive · TLS</SelectItem><SelectItem value="mieru">Mieru</SelectItem><SelectItem value="hysteria">Hysteria · QUIC</SelectItem><SelectItem value="hysteria2">Hysteria2 · QUIC</SelectItem><SelectItem value="tuic">TUIC · QUIC</SelectItem><SelectItem value="anytls">AnyTLS · TLS</SelectItem><SelectItem value="http">HTTP</SelectItem><SelectItem value="socks">SOCKS5</SelectItem><SelectItem value="trojan">Trojan</SelectItem><SelectItem value="vmess">VMess</SelectItem><SelectItem value="vless">VLESS</SelectItem><SelectItem value="shadowsocks">Shadowsocks</SelectItem></SelectContent>
          </Select>
        </div>
        {settings.protocol === "naive" && <NaiveFields udp={settings.udp_over_tcp} onUDPChange={udp_over_tcp => setSettings({...settings, udp_over_tcp})} quic={settings.quic} disabled={mutation.isPending} onChange={quic => setSettings({...settings, quic})} />}
        {settings.protocol === "mieru" && <MieruFields value={settings} disabled={mutation.isPending} onChange={next=>{const {traffic_pattern,...rest}=settings;setSettings({...rest,transport:next.transport,...(next.traffic_pattern?{traffic_pattern:next.traffic_pattern}:{})})}}/>}
        {settings.protocol === "vmess" && <TransportSecurityField plaintext={settings.security==="none"} disabled={mutation.isPending} onChange={plaintext=>{const {server_name,certificate_ref,security,ech,...rest}=settings;setSettings({...rest,...(plaintext?{security:"none"}:{ech,server_name:server_name||settings.server,certificate_ref:certificate_ref||"main"})});}}/>}
        {(settings.protocol === "vless" || settings.protocol==="trojan") && <RealityServerFields value={settings} onChange={setSettings} disabled={mutation.isPending}/>}
        {!((settings.protocol === "vless" || settings.protocol === "trojan") && settings.security === "reality") && settings.protocol !== "naive" && settings.protocol !== "mieru" && settings.protocol !== "shadowsocks" && settings.protocol !== "http" && settings.protocol !== "socks" && settings.protocol !== "anytls" && settings.protocol !== "hysteria" && settings.protocol !== "hysteria2" && settings.protocol !== "tuic" && <NodeTransportFields managed extraConfigured={node?.xhttp_extra_configured} value={settings} onChange={setSettings} disabled={mutation.isPending}/> }
        {(settings.protocol==="trojan"||settings.protocol==="vmess"||settings.protocol==="vless") && <MultiplexFields value={settings.multiplex} disabled={mutation.isPending} onChange={multiplex=>setSettings({...settings,multiplex})}/> }
        {(settings.protocol==="trojan"||settings.protocol==="vmess"||settings.protocol==="vless") && settings.security!=="none" && settings.security!=="reality" && <ECHServerFields value={settings.ech} disabled={mutation.isPending} onChange={ech=>setSettings({...settings,ech})}/> }
        {(settings.protocol === "http" || settings.protocol === "socks") && <div className="flex items-center gap-3"><Checkbox id="node-http-tls" checked={settings.tls_enabled} disabled={mutation.isPending} onCheckedChange={checked=>{const {server_name,certificate_ref,...common}=settings;setSettings({...common,tls_enabled:checked===true,...(checked===true?{server_name:server_name||settings.server,certificate_ref:certificate_ref||"main"}:{})});}}/><Label className="m-0!" htmlFor="node-http-tls">{t("httpNode.tls")}</Label></div>}
        {settings.protocol === "hysteria" && <BandwidthFields disabled={mutation.isPending} value={{upload:settings.receive_bps/125000,download:settings.send_bps/125000}} onChange={value=>setSettings({...settings,receive_bps:Math.round(value.upload*125000),send_bps:Math.round(value.download*125000)})}/>}
        {(settings.protocol === "hysteria" || settings.protocol === "hysteria2") && <ObfuscationFields method={settings.protocol==="hysteria"?"xplus":"salamander"} enabled={settings.obfs_enabled??false} disabled={mutation.isPending} onEnabledChange={enabled=>setSettings({...settings,obfs_enabled:enabled})}/>}
        {(settings.protocol === "hysteria" || settings.protocol === "hysteria2") && <PortHoppingFields protocol={settings.protocol} value={settings} managed disabled={mutation.isPending} onChange={value=>setSettings({...settings,...value})}/>}
        {settings.protocol === "tuic" && <TuicFields value={settings} disabled={mutation.isPending} onChange={next=>setSettings({...settings,...next})}/> }
        {settings.protocol === "vless" && <div className="space-y-2">
          <Label htmlFor="node-flow">Flow</Label>
          <Select value={settings.flow || "none"} disabled={mutation.isPending} onValueChange={flow=>{if(flow==="none"||flow==="xtls-rprx-vision")setSettings({...settings,flow:flow==="none"?"":flow});}}>
            <SelectTrigger className="w-full" id="node-flow"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">{t("nodes.flowDefault")}</SelectItem><SelectItem value="xtls-rprx-vision" disabled={settings.security==='none'||(settings.network!==undefined&&settings.network!=='tcp')}>Vision</SelectItem></SelectContent>
          </Select>
        </div>}
        {settings.protocol==='vless'&&<VlessServerEncryptionFields value={settings.encryption} disabled={mutation.isPending} onChange={encryption=>setSettings({...settings,encryption})}/>}
        {settings.protocol === "shadowsocks" && <div className="space-y-2">
          <Label htmlFor="node-cipher">{t("nodes.cipher")}</Label>
          <Select value={settings.cipher} disabled={mutation.isPending} onValueChange={(cipher) => {
            const parsed=shadowsocksCipherSchema.safeParse(cipher);if(parsed.success){const {listen_port_end,server_port_end,...rest}=settings;setSettings({...rest,cipher:parsed.data,...(parsed.data==="2022-blake3-chacha20-poly1305"?{listen_port_end,server_port_end}:{})});}
          }}><SelectTrigger className="w-full" id="node-cipher"><SelectValue /></SelectTrigger><SelectContent>
            {shadowsocksCipherSchema.options.map(cipher => <SelectItem key={cipher} value={cipher}>{cipher}</SelectItem>)}
          </SelectContent></Select>
        </div>}
        {node?.settings.protocol==="shadowsocks"&&settings.protocol==="shadowsocks"&&node.settings.cipher!==settings.cipher&&<p role="status" className="rounded-lg border bg-muted/40 p-3 text-sm">{t("ss2022.cipherChange")}</p>}
        {settings.protocol==="shadowsocks"&&shadowsocksKeySize(settings.cipher)>0&&<p className="hint">{t(settings.protocol==="shadowsocks"&&settings.cipher==="2022-blake3-chacha20-poly1305"?"chachaPorts.hint":"ss2022.managedHint")}</p>}
        {!node && snapshot.site_dns_template && <p className="hint">{t(initialIP ? "siteDNS.detectedHint" : "siteDNS.createHint", {template:snapshot.site_dns_template})}</p>}
        {node?.site_dns && <p className="hint">{t("siteDNS.editHint")}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          {fields.filter(field=>settings.protocol!=="socks"||field!=="server_name").map((field) => (
            <div key={field} className="space-y-2">
              <Label htmlFor={"node-" + field}>{field === "server" && !node && snapshot.site_dns_template ? t("siteDNS.target") : t("nodes." + field)}</Label>
              <Input
                id={"node-" + field}
                value={settings[field] ?? ""}
                type={
                  field === "port" || field === "server_port"
                    ? "number"
                    : "text"
                }
                min={
                  field === "port" || field === "server_port" ? 1 : undefined
                }
                max={
                  field === "port" || field === "server_port"
                    ? 65535
                    : undefined
                }
                required
                disabled={mutation.isPending}
                onChange={(event) => {
                  if (settings.protocol!=="shadowsocks" && settings.protocol!=="mieru" && field === "server" && ((settings.protocol === "socks" && settings.tls_enabled) || ((!node && snapshot.site_dns_template) && usesManagedTLS(settings)))) {
                    setSettings({...settings,server:event.target.value,server_name:event.target.value});
                    return;
                  }
                  setSettings({...settings,[field]:field === "port" || field === "server_port" ? Number(event.target.value) : event.target.value});
                }}
              />
            </div>
          ))}
        </div>
        {settings.protocol === "anytls" && <Collapsible defaultOpen={settings.padding_scheme.length>0} className="space-y-3">
          <CollapsibleTrigger asChild><Button type="button" variant="outline">{t("anytlsNode.padding")}</Button></CollapsibleTrigger>
          <CollapsibleContent className="space-y-2">
            <Label className="sr-only" htmlFor="node-padding">{t("anytlsNode.padding")}</Label>
            <Textarea id="node-padding" value={settings.padding_scheme.join("\n")} disabled={mutation.isPending} maxLength={16384} aria-describedby="node-padding-hint" onChange={event=>setSettings({...settings,padding_scheme:event.target.value ? event.target.value.split("\n") : []})}/>
            <p id="node-padding-hint" className="text-sm text-muted-foreground">{t("anytlsNode.paddingHint")}</p>
          </CollapsibleContent>
        </Collapsible>}
        {(settings.protocol === "mieru"||(settings.protocol==="shadowsocks"&&settings.cipher==="2022-blake3-chacha20-poly1305")) && <ManagedPortRangeFields value={settings} memberPorts={settings.protocol==="shadowsocks"} members={node?node.member_ids.length+node.pending_member_count:1} disabled={mutation.isPending} onChange={next=>setSettings({...settings,...next})}/>}
        <p hidden={((settings.protocol==="vmess"||settings.protocol==="vless")&&settings.security==="none")||((settings.protocol==="trojan"||settings.protocol==="vless")&&settings.security==="reality")} className="text-sm text-muted-foreground">
          {t(settings.protocol === "mieru" ? "mieru.managedHint" : settings.protocol === "socks" ? "socksNode.connectionHint" : usesManagedTLS(settings) ? (node?.site_dns || (!node && snapshot.site_dns_template) ? "siteDNS.certificateHint" : "nodes.certificateHint") : settings.protocol === "http" ? "httpNode.plainHint" : (settings.protocol==="vmess"||settings.protocol==="vless")&&settings.security==="none" ? "reality.noTLSHint" : "nodes.shadowsocksHint")}
        </p>
        <p className="text-sm text-muted-foreground">
          {t("nodes.sharingManaged")}
        </p>
        {invalid && <p role="alert">{t("nodes.invalid")}</p>}
        <Feedback error={mutation.error} />
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={mutation.isPending}
            onClick={() => guard.discard(close)}
          >
            {t("machines.cancel")}
          </Button>
          <Button disabled={mutation.isPending}>{t("common.submit")}</Button>
        </div>
      </form>
    </Modal>
  );
}

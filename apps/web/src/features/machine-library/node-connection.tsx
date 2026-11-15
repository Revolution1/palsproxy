import {MemberPortStatus} from "./member-port-status";
import {usesManagedTLS,effectiveH2Hosts} from "@palsproxy/contracts";
import { useTranslation } from "react-i18next";
import type { nodeDetailSchema, z } from "@palsproxy/contracts";
import { MachineCertificates } from "./certificates";
import { NodeDNSBinding } from "./dns-binding";
import { NodeDNS } from "./node-dns";
import { DNSExpectation } from "./dns-expectation";
import { DNSConnections } from "./dns-connections";

// Compose user tasks here; each module retains its own queries and guarded actions.
export function NodeConnection({
  machineId,
  node,
}: {
  machineId: string;
  node: z.infer<typeof nodeDetailSchema>["node"];
}) {
  const { t } = useTranslation();
  const nodeId = node.node_id;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      {node.site_dns && <section className="panel space-y-2"><h2>{t("siteDNS.title")}</h2><p className="break-all">{node.site_dns.name}</p><p>{t(`siteDNS.${node.site_dns.state}`)}</p><p className="text-sm text-muted-foreground">{t("siteDNS.hint")}</p></section>}
      {!node.archived_at&&<MemberPortStatus node={node}/>}
      <div className={"grid min-w-0 items-start gap-6" + (usesManagedTLS(node.settings) && !node.archived_at ? " xl:grid-cols-2" : "")}>
        <section
          className="panel min-w-0 space-y-5"
          aria-label={t("nodeConnection.settings")}
        >
          <h2>{t("nodeConnection.settings")}</h2>
          <dl className={"grid gap-4 text-sm sm:grid-cols-2" + (usesManagedTLS(node.settings) ? " xl:grid-cols-1 2xl:grid-cols-2" : " xl:grid-cols-3")}>
            {(
              [
                "server",
                "server_port",
                ...(usesManagedTLS(node.settings) ? ["server_name", "certificate_ref"] as const : (node.settings.protocol === "vless" || node.settings.protocol === "trojan") && node.settings.security === "reality" ? ["server_name"] as const : node.settings.protocol === "shadowsocks" ? ["cipher"] as const : []),
                "listen",
                "port",
              ] as const
            ).map((field) => (
              <div key={field} className="min-w-0">
                <dt className="text-muted-foreground">{t("nodes." + field)}</dt>
                <dd className="mt-1 break-all">{field === "cipher" ? (node.settings.protocol === "shadowsocks" ? node.settings.cipher : "") : (node.settings.protocol==="mieru"||node.settings.protocol==="shadowsocks") && field==="port" && node.settings.listen_port_end!==undefined ? `${node.settings.port}–${node.settings.listen_port_end}` : (node.settings.protocol==="mieru"||node.settings.protocol==="shadowsocks") && field==="server_port" && node.settings.server_port_end!==undefined ? `${node.settings.server_port}–${node.settings.server_port_end}` : node.settings[field]}</dd>
              </div>
            ))}
            {node.settings.protocol === "tuic" && <>
              <div><dt className="text-muted-foreground">ALPN</dt><dd className="mt-1 break-all">{(node.settings.alpn?.length?node.settings.alpn:["h3"]).join(", ")}</dd></div>
              <div><dt className="text-muted-foreground">{t("tuic.relay")}</dt><dd className="mt-1">{t(node.settings.udp_relay_mode==="quic"?"tuic.quic":"tuic.native")}</dd></div>
              <div><dt className="text-muted-foreground">{t("quicNode.congestion")}</dt><dd className="mt-1">{node.settings.congestion_control}</dd></div>
            </>}
            {(node.settings.protocol === "hysteria" || node.settings.protocol === "hysteria2") && node.settings.ports && <>
              <div><dt className="text-muted-foreground">{t("portHopping.ports")}</dt><dd className="mt-1 break-all">{node.settings.ports}</dd></div>
              <div><dt className="text-muted-foreground">{t("portHopping.interval")}</dt><dd className="mt-1">{node.settings.hop_interval??(node.settings.protocol==="hysteria"?10:30)}</dd></div>
              <p className="text-sm text-muted-foreground sm:col-span-2">{t("portHopping.forwarding",{port:node.settings.port})}</p>
            </>}
            {node.settings.protocol === "hysteria" && <>
              <div><dt className="text-muted-foreground">{t("quicNode.upload")}</dt><dd className="mt-1">{node.settings.receive_bps/125000}</dd></div>
              <div><dt className="text-muted-foreground">{t("quicNode.download")}</dt><dd className="mt-1">{node.settings.send_bps/125000}</dd></div>
            </>}
            {node.settings.protocol!=="naive"&&node.settings.protocol!=="mieru"&&node.settings.protocol!=="shadowsocks"&&node.settings.protocol!=="http"&&node.settings.protocol!=="socks"&&node.settings.protocol!=="anytls"&&node.settings.protocol!=="hysteria"&&node.settings.protocol!=="hysteria2"&&node.settings.protocol!=="tuic"&&<>
              <div><dt className="text-muted-foreground">{t('nodeTransport.network')}</dt><dd className="mt-1">{node.settings.network==='h2'?'HTTP/2':node.settings.network==='xhttp'?'XHTTP':node.settings.network==='httpupgrade'?'HTTPUpgrade':node.settings.network==='grpc'?'gRPC':node.settings.network==='ws'?'WebSocket':'TCP'}</dd></div>
              {node.settings.network==='httpupgrade'&&<><div><dt className="text-muted-foreground">{t('nodeTransport.upgradePath')}</dt><dd className="mt-1 break-all">{node.settings.httpupgrade_path??'/'}</dd></div><div><dt className="text-muted-foreground">{t('nodeTransport.upgradeHost')}</dt><dd className="mt-1 break-all">{node.settings.httpupgrade_host||'—'}</dd></div></>}
              {node.settings.network==='xhttp'&&<><div><dt className="text-muted-foreground">{t('nodeTransport.xhttpPath')}</dt><dd className="mt-1 break-all">{node.settings.xhttp_path??'/'}</dd></div><div><dt className="text-muted-foreground">{t('nodeTransport.xhttpHost')}</dt><dd className="mt-1 break-all">{node.settings.xhttp_host||'—'}</dd></div><div><dt className="text-muted-foreground">{t('nodeTransport.xhttpMode')}</dt><dd className="mt-1">{node.settings.xhttp_mode??'auto'}</dd></div></>}
              {node.settings.network==='h2'&&<><div><dt className="text-muted-foreground">{t('nodeTransport.h2Path')}</dt><dd className="mt-1 break-all">{node.settings.h2_path??'/'}</dd></div><div><dt className="text-muted-foreground">{t('nodeTransport.h2Host')}</dt><dd className="mt-1 whitespace-pre-line break-all">{effectiveH2Hosts(node.settings).join('\n')||'—'}</dd></div></>}
              {node.settings.network==='grpc'&&<div className="min-w-0"><dt className="text-muted-foreground">{t('nodeTransport.service')}</dt><dd className="mt-1 break-all">{node.settings.grpc_service_name??'GunService'}</dd></div>}
              {node.settings.network==='ws'&&<>
                <div className="min-w-0"><dt className="text-muted-foreground">{t('nodeTransport.path')}</dt><dd className="mt-1 break-all">{node.settings.ws_path??'/'}</dd></div>
                <div className="min-w-0"><dt className="text-muted-foreground">{t('nodeTransport.host')}</dt><dd className="mt-1 break-all">{node.settings.ws_host||'—'}</dd></div>
              </>}
            </>}
            {("multiplex" in node.settings)&&node.settings.multiplex&&<div className="min-w-0"><dt className="text-muted-foreground">{t("multiplex.protocol")}</dt><dd className="mt-1">{node.settings.multiplex.protocol}{node.settings.multiplex.padding ? " · "+t("multiplex.padding") : ""}</dd></div>}
            {("ech" in node.settings)&&node.settings.ech&&<div className="min-w-0"><dt className="text-muted-foreground">{t("ech.publicName")}</dt><dd className="mt-1 break-all">{node.settings.ech.public_name}</dd></div>}
            {node.xhttp_extra_configured&&<div className="min-w-0 sm:col-span-2"><dt className="text-muted-foreground">{t("xhttpExtra.title")}</dt><dd className="mt-1">{t("xhttpExtra.configured")}</dd><p className="mt-2 text-sm text-muted-foreground">{t("xhttpExtra.keepHint")}</p></div>}
            {(node.settings.protocol === "vmess" || node.settings.protocol === "vless" || node.settings.protocol==="trojan") && <div><dt className="text-muted-foreground">{t("reality.security")}</dt><dd className="mt-1 font-medium">{node.settings.security==="none"?t("reality.noTLS"):node.settings.security==="reality"?"Reality":"TLS"}</dd></div>}
            {node.settings.protocol==='vless'&&node.settings.encryption&&<div className="min-w-0 sm:col-span-2"><dt className="text-muted-foreground">{t('vlessEncryption.summary')}</dt><dd className="mt-1 break-words font-medium">{node.settings.encryption.authentications.map(v=>v==='x25519'?'X25519':'ML-KEM-768').join(' → ')} · {node.settings.encryption.mode} · {node.settings.encryption.rtt}</dd><p className="mt-2 text-sm text-muted-foreground">{t('vlessEncryption.compatibility')}</p></div>}
            {(node.settings.protocol === "vless" || node.settings.protocol === "trojan") && node.settings.security === "reality" && <>
 <div><dt className="text-muted-foreground">{t("reality.target")}</dt><dd className="mt-1 break-all">{node.settings.reality_target}</dd></div>
 <div><dt className="text-muted-foreground">{t("reality.shortID")}</dt><dd className="mt-1">{node.settings.reality_short_id || "—"}</dd></div>
 <p className="text-muted-foreground sm:col-span-2">{t("reality.managedHint")}</p></>}
            {node.settings.protocol==='mieru'&&node.settings.traffic_pattern&&<div className="min-w-0"><dt className="text-muted-foreground">{t('mieru.trafficPattern')}</dt><dd className="mt-1 break-all font-mono">{node.settings.traffic_pattern}</dd></div>}
            {node.settings.protocol === "mieru" && <div><dt className="text-muted-foreground">{t("nodeTransport.network")}</dt><dd className="mt-1">{node.settings.transport.toUpperCase()}</dd></div>}
            {node.settings.protocol === "naive" && <>
              <div><dt className="text-muted-foreground">{t("nodeTransport.network")}</dt><dd className="mt-1">{node.settings.quic ? "HTTP/3 · QUIC" : "HTTP/1.1 · HTTP/2"}</dd></div>
              {node.settings.udp_over_tcp && <div><dt className="text-muted-foreground">{t("sources.udp")}</dt><dd className="mt-1">UDP over TCP</dd></div>}
            </>}
          </dl>
        </section>
        {!node.archived_at && usesManagedTLS(node.settings) && (
          <MachineCertificates
            machineId={machineId}
            nodeId={nodeId}
            node={node}
            standalone
          />
        )}
      </div>
      <section
        className="panel flex min-w-0 flex-col gap-5"
        aria-label={t("nodeConnection.dns")}
      >
        <div className="space-y-2">
          <h2>{t("nodeConnection.dns")}</h2>
          <p className="text-sm text-muted-foreground">
            {t(
              node.archived_at
                ? "nodeConnection.historyHint"
                : node.site_dns ? "siteDNS.checkHint" : "nodeConnection.dnsHint",
            )}
          </p>
        </div>
        {!node.site_dns && <NodeDNSBinding
          hideEmpty={!node.archived_at}
          machineId={machineId}
          nodeId={nodeId}
          revision={node.revision}
        />}
        {!node.archived_at && (
          <>
            <NodeDNS
              key={nodeId + ":" + node.revision}
              machineId={machineId}
              nodeId={nodeId}
              revision={node.revision}
            />
            {!node.site_dns && <DNSExpectation
              machineId={machineId}
              nodeId={nodeId}
              revision={node.revision}
            />}
            {!node.site_dns && <DNSConnections
              key={nodeId + ":" + node.revision}
              target={{
                machineId,
                nodeId,
                revision: node.revision,
                host: node.settings.server,
              }}
            />}
          </>
        )}
      </section>
    </div>
  );
}

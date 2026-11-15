import {grpcClientServiceName} from '@palsproxy/contracts';
import { manualNodeSchema, privateNodeConfigSchema, z } from '@palsproxy/contracts';
import { RenderError, type RenderNode } from './render.ts';

const inputSchema=z.object({
 source_id:z.uuid(),node_id:z.uuid(),machine_id:z.uuid(),
 revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
 name:z.string().trim().min(1).max(80),
 config:privateNodeConfigSchema,
}).strict();

/** Internal projection, not an authorization boundary.
 * The caller must authorize current source visibility and member status, verify
 * the latest sealed configuration, then recheck source/node versions atomically
 * before serving bytes. Never persist this member-specific result as a shared
 * source snapshot or share a render cache between members.
 */
export function projectManagedNode(input:unknown,memberId:string):RenderNode|null {
 const parsed=inputSchema.safeParse(input);
 if(!parsed.success||!z.uuid().safeParse(memberId).success)throw new RenderError('invalid_managed_projection');
 const data=parsed.data,config=data.config;
 if(config.node_id!==data.node_id||config.machine_id!==data.machine_id||config.revision!==data.revision)throw new RenderError('invalid_managed_projection');
 const member=config.members.find(m=>m.member_id===memberId);
 if(!member)return null;
 // Build the public client connection explicitly. Never spread a private config.
 const settings=config.settings;
 // Xray matches the URL pathname only. A managed client's path must match that listener;
 // arbitrary upstream sources retain their original query semantics in the renderer.
 const transport=settings.protocol!=="naive"&&settings.protocol!=="mieru"&&settings.protocol!=="shadowsocks"&&settings.protocol!=="http"&&settings.protocol!=="socks"&&settings.protocol!=="anytls"&&settings.protocol!=="hysteria"&&settings.protocol!=="hysteria2"&&settings.protocol!=="tuic"?{multiplex:settings.multiplex,network:settings.network,grpc_service_name:settings.network==='grpc'?grpcClientServiceName(settings.grpc_service_name):undefined,httpupgrade_path:settings.httpupgrade_path,httpupgrade_host:settings.httpupgrade_host,xhttp_path:settings.xhttp_path,xhttp_host:settings.xhttp_host,xhttp_mode:settings.xhttp_mode,xhttp_extra:settings.xhttp_extra,h2_path:settings.h2_path,h2_host:settings.h2_host,h2_hosts:settings.h2_hosts,ws_path:settings.ws_path?new URL(settings.ws_path,'https://transport.invalid').pathname:undefined,ws_host:settings.ws_host}:{};
 const hopping=(settings.protocol==="hysteria" || settings.protocol==="hysteria2")?{...(settings.ports?{ports:settings.ports}:{}),...(settings.hop_interval!==undefined?{hop_interval:settings.hop_interval}:{})}:{};
 const connection={...(config.ech_config_list?{ech_config_list:config.ech_config_list}:{}),...transport,...hopping,name:data.name,server:settings.server,port:settings.server_port+(member.port_offset??0),password:member.password,udp:true};
 const node=manualNodeSchema.parse(settings.protocol==='naive' ? {...connection,protocol:'naive',...(settings.quic===undefined?{}:{quic:settings.quic}),username:member.username,sni:settings.server_name,udp:settings.udp_over_tcp??false} : settings.protocol==='mieru' ? {...connection,protocol:'mieru',username:member.username,transport:settings.transport,traffic_pattern:settings.traffic_pattern,...(settings.server_port_end===undefined?{}:{port_range:`${settings.server_port}-${settings.server_port_end}`})} : settings.protocol==='hysteria' ? {...connection,protocol:'hysteria',...(settings.obfs_enabled?{obfs_enabled:true,obfs_password:config.obfs_password}:{}),sni:settings.server_name,alpn:['hysteria'],up_mbps:settings.receive_bps/125000,down_mbps:settings.send_bps/125000} : settings.protocol==='hysteria2' ? {...connection,protocol:'hysteria2',sni:settings.server_name,alpn:[],...(settings.obfs_enabled?{obfs_enabled:true,obfs_password:config.obfs_password}:{})} : settings.protocol==='tuic' ? {...connection,protocol:'tuic',uuid:member.uuid,sni:settings.server_name,alpn:settings.alpn?.length?settings.alpn:["h3"],...(settings.udp_relay_mode?{udp_relay_mode:settings.udp_relay_mode}:{}),congestion_control:settings.congestion_control} : settings.protocol==='anytls' ? {...connection,protocol:'anytls',sni:settings.server_name,alpn:[]} : settings.protocol==='socks' ? {...connection,protocol:'socks',username:member.username,tls:settings.tls_enabled} : settings.protocol==='http' ? {...connection,protocol:'http',username:member.username,tls:settings.tls_enabled,udp:false,...(settings.tls_enabled?{sni:settings.server_name}:{})} : settings.protocol==='shadowsocks'
  ? {...connection,protocol:'ss',cipher:settings.cipher,password:config.server_key?config.server_key+':'+member.password:member.password}
  : settings.protocol==='vless' ? {...connection,protocol:'vless',...(config.vless_encryption?{encryption:config.vless_encryption}:{}),...(settings.security==="reality"?{security:"reality",reality_public_key:config.reality_public_key,reality_short_id:settings.reality_short_id,client_fingerprint:"chrome"}:{}),...(settings.security==="none"?{security:"none"}:{}),flow:settings.flow,sni:settings.server_name,alpn:[]} : settings.protocol==='vmess' ? {...connection,protocol:'vmess',security:'auto',...(settings.security==="none"?{tls:false}:{}),sni:settings.server_name,alpn:[]} : {...connection,protocol:'trojan',...(settings.security==="reality"?{security:"reality",reality_public_key:config.reality_public_key,reality_short_id:settings.reality_short_id,client_fingerprint:"chrome"}:{}),sni:settings.server_name,alpn:[]});
 return {source_id:data.source_id,node_id:data.node_id,node};
}

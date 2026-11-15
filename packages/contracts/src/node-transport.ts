import {xhttpExtraSchema,validXHTTPExtra,type XHTTPExtra} from "./xhttp-extra.ts";
import {transportPathSchema as path,transportHostSchema as host} from "./transport-address.ts";
import {grpcServiceNameSchema} from "./grpc-service.ts";
import { z } from "zod";
export type H2HostSettings = { h2_host?: string; h2_hosts?: string[] };
export const h2HostsSchema = z
  .array(host.min(1).refine((value) => !value.includes(",")))
  .min(1)
  .max(16)
  .refine(
    (values) =>
      new Set(values.map((value) => value.toLowerCase())).size ===
      values.length,
  );
export function effectiveH2Hosts(value: H2HostSettings): string[] {
  return value.h2_hosts
    ? [...value.h2_hosts]
    : value.h2_host
      ? [value.h2_host]
      : [];
}
export const tlsTransportFields = {
  network: z
    .enum(["tcp", "ws", "grpc", "httpupgrade", "xhttp", "h2"])
    .optional(),
  grpc_service_name: grpcServiceNameSchema.optional(),
  h2_path: path.optional(),
  h2_host: host.refine((value) => !value.includes(",")).optional(),
  h2_hosts: h2HostsSchema.optional(),
  xhttp_extra: xhttpExtraSchema.optional(),
  xhttp_path: path.optional(),
  xhttp_host: host.optional(),
  xhttp_mode: z
    .enum(["auto", "stream-one", "stream-up", "packet-up"])
    .optional(),
  httpupgrade_path: path.optional(),
  httpupgrade_host: host.optional(),
  ws_path: path.optional(),
  ws_host: host.optional(),
};
export function validTLSTransport(value: {
  network?: string;
  ws_path?: string;
  ws_host?: string;
  flow?: string;
  grpc_service_name?: string;
  httpupgrade_path?: string;
  httpupgrade_host?: string;
  xhttp_path?: string;
  xhttp_host?: string;
  xhttp_mode?: string;
  xhttp_extra?: XHTTPExtra;
  h2_path?: string;
  h2_host?: string;
  h2_hosts?: string[];
}): boolean {
  return (
    validXHTTPExtra(value) &&
    (value.network === "ws" ||
      (value.ws_path === undefined && value.ws_host === undefined)) &&
    (value.network === "h2" ||
      (value.h2_path === undefined &&
        value.h2_host === undefined &&
        value.h2_hosts === undefined)) &&
    !(value.h2_host !== undefined && value.h2_hosts !== undefined) &&
    (value.network === "xhttp" ||
      (value.xhttp_path === undefined &&
        value.xhttp_host === undefined &&
        value.xhttp_mode === undefined && value.xhttp_extra === undefined)) &&
    (value.network === "httpupgrade" ||
      (value.httpupgrade_path === undefined &&
        value.httpupgrade_host === undefined)) &&
    (value.network === "grpc" || value.grpc_service_name === undefined) &&
    !(value.flow && value.network !== undefined && value.network !== "tcp")
  );
}

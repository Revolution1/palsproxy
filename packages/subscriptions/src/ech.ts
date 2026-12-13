import {
  createECHConfigList,
  echConfigListSchema,
  echDnsSchema,
  type ECHDNS,
  z,
} from "@palsproxy/contracts";

type ClientECH = { ech_config_list?: string; ech_dns?: ECHDNS };

export const mihomoECHOptionsSchema = z
  .object({
    enable: z.boolean(),
    config: z.union([z.literal(""), echConfigListSchema]).optional(),
    "query-server-name": z
      .union([z.literal(""), echDnsSchema.shape.query_server_name])
      .optional(),
  })
  .strict()
  .transform((options): ClientECH => {
    if (!options.enable) return {};
    if (options.config) return { ech_config_list: options.config };
    const name = options["query-server-name"];
    return { ech_dns: name ? { query_server_name: name } : {} };
  });

export function mihomoECH(node: ClientECH) {
  if (node.ech_config_list)
    return { "ech-opts": { enable: true, config: node.ech_config_list } };
  if (node.ech_dns) {
    const name = node.ech_dns.query_server_name;
    return {
      "ech-opts": { enable: true, ...(name && { "query-server-name": name }) },
    };
  }
  return {};
}

export function singBoxECH(node: ClientECH) {
  if (node.ech_config_list) {
    const config = [
      "-----BEGIN ECH CONFIGS-----",
      ...node.ech_config_list.match(/.{1,64}/g)!,
      "-----END ECH CONFIGS-----",
    ];
    return { min_version: "1.3", ech: { enabled: true, config } };
  }
  if (node.ech_dns)
    return { min_version: "1.3", ech: { enabled: true, ...node.ech_dns } };
  return {};
}

export function redactedECH(node: ClientECH): ClientECH {
  if (node.ech_config_list) {
    return {
      ech_config_list: createECHConfigList(
        "redacted.invalid",
        new Uint8Array([9, ...new Array(31).fill(0)]),
      ),
    };
  }
  if (node.ech_dns)
    return {
      ech_dns: node.ech_dns.query_server_name
        ? { query_server_name: "redacted.invalid" }
        : {},
    };
  return {};
}

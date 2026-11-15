import { z } from "zod";
import { nodeHostSchema } from "./node-host.ts";

// A structured, bounded client transport configuration; never a command or executable path.
const clientFingerprint = z.enum(["chrome", "firefox", "safari", "ios"]);
const restlsScript = z
  .string()
  .min(1)
  .max(4096)
  .regex(/^\d+(?:[?~]\d+)?(?:<\d+)?(?:,\d+(?:[?~]\d+)?(?:<\d+)?)*$/)
  .refine((value) =>
    value.split(",").every((line) => {
      const match = /^(\d+)(?:[?~](\d+))?(?:<(\d+))?$/.exec(line);
      if (!match) return false;
      return (
        Number(match[1]) + Number(match[2] ?? 0) <= 16384 &&
        Number(match[3] ?? 0) <= 255
      );
    }),
  );
export const shadowsocksPluginSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("shadow-tls"),
      host: nodeHostSchema,
      version: z.union([z.literal(2), z.literal(3)]).default(2),
      client_fingerprint: clientFingerprint.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("restls"),
      host: nodeHostSchema,
      version_hint: z.literal("tls13").default("tls13"),
      restls_script: restlsScript.default("123"),
      client_fingerprint: clientFingerprint.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("obfs"),
      mode: z.enum(["http", "tls"]).default("http"),
      host: nodeHostSchema.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("v2ray-plugin"),
      mode: z.literal("websocket").default("websocket"),
      host: nodeHostSchema.optional(),
      path: z
        .string()
        .min(1)
        .max(2048)
        .regex(/^\/[^\u0000-\u0020\u007f]*$/)
        .default("/"),
      tls: z.boolean().default(false),
      mux: z.boolean().default(false),
    })
    .strict(),
]);
export type ShadowsocksPlugin = z.infer<typeof shadowsocksPluginSchema>;

export function usesSSPluginPassword(plugin?: { type: string }): boolean {
  return plugin?.type === "shadow-tls" || plugin?.type === "restls";
}
export const ssPluginPasswordSchema = z
  .string()
  .min(1)
  .max(512)
  .refine((v) => new TextEncoder().encode(v).length <= 512);
export function validSSPluginPassword(
  node: {
    protocol: string;
    plugin?: { type: string };
    plugin_password?: string;
  },
  required = true,
): boolean {
  if (node.protocol !== "ss") return true;
  return usesSSPluginPassword(node.plugin)
    ? !required || !!node.plugin_password
    : node.plugin_password === undefined;
}

import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import {
  parseVlessDotConfig,
  renderVlessDotConfig,
  type managedNodeSettingsSchema,
  type privateNodeConfigSchema,
  type z,
  type ManualNode,
} from "@palsproxy/contracts";
import { AppError } from "../services/errors.ts";
type Settings = z.infer<typeof managedNodeSettingsSchema>;
type Private = z.infer<typeof privateNodeConfigSchema>;
const decode = (v: string) =>
  Uint8Array.from(
    atob(
      v
        .replaceAll("-", "+")
        .replaceAll("_", "/")
        .padEnd(Math.ceil(v.length / 4) * 4, "="),
    ),
    (c) => c.charCodeAt(0),
  );
export async function vlessNodeKeys(
  settings: Settings,
  previous?: Private,
): Promise<{ vless_encryption?: string; vless_decryption?: string }> {
  if (settings.protocol !== "vless" || !settings.encryption) return {};
  const opts = settings.encryption;
  let privateKeys: Uint8Array[] = [],
    publicKeys: Uint8Array[] = [];
  if (
    previous?.settings.protocol === "vless" &&
    previous.settings.encryption &&
    JSON.stringify(previous.settings.encryption.authentications) ===
      JSON.stringify(opts.authentications) &&
    previous.vless_decryption &&
    previous.vless_encryption
  ) {
    privateKeys =
      parseVlessDotConfig(previous.vless_decryption, true)?.keys ?? [];
    publicKeys = parseVlessDotConfig(previous.vless_encryption)?.keys ?? [];
  }
  if (
    privateKeys.length !== opts.authentications.length ||
    publicKeys.length !== privateKeys.length
  ) {
    privateKeys = [];
    publicKeys = [];
    for (const auth of opts.authentications) {
      if (auth === "x25519") {
        const pair = (await crypto.subtle.generateKey("X25519", true, [
          "deriveBits",
        ])) as CryptoKeyPair;
        const key = await crypto.subtle.exportKey("jwk", pair.privateKey);
        if (!key.d || !key.x)
          throw new AppError(
            "node_configuration_unavailable",
            503,
            "节点密钥不可用。",
          );
        privateKeys.push(decode(key.d));
        publicKeys.push(decode(key.x));
      } else {
        const seed = crypto.getRandomValues(new Uint8Array(64)),
          pair = ml_kem768.keygen(seed);
        privateKeys.push(seed);
        publicKeys.push(pair.publicKey);
        pair.secretKey.fill(0);
      }
    }
  }
  const max = opts.reuse_seconds_max;
  const session =
    String(opts.reuse_seconds) + (max === undefined ? "" : "-" + max) + "s";
  const server = renderVlessDotConfig({
    mode: opts.mode,
    session,
    padding: opts.server_padding ?? "",
    keys: privateKeys,
  });
  const client = renderVlessDotConfig({
    mode: opts.mode,
    session: opts.rtt,
    padding: opts.client_padding ?? "",
    keys: publicKeys,
  });
  for (const key of privateKeys) key.fill(0);
  return { vless_decryption: server, vless_encryption: client };
}
/** Run once before persisting an upstream source, outside hot response-schema parsing. */
export async function validateVlessClientKeys(node: ManualNode): Promise<void> {
  if (
    node.protocol !== "vless" ||
    !node.encryption ||
    node.encryption === "none"
  )
    return;
  const config = parseVlessDotConfig(node.encryption);
  if (!config) throw new AppError("invalid_input", 400, "VLESS 加密配置无效。");
  try {
    let pair: CryptoKeyPair | undefined;
    for (const key of config.keys) {
      if (key.length === 32) {
        pair ??= (await crypto.subtle.generateKey("X25519", false, [
          "deriveBits",
        ])) as CryptoKeyPair;
        const pub = await crypto.subtle.importKey(
          "raw",
          key as Uint8Array<ArrayBuffer>,
          { name: "X25519" },
          false,
          [],
        );
        const secret = await crypto.subtle.deriveBits(
          { name: "X25519", public: pub },
          pair.privateKey,
          256,
        );
        new Uint8Array(secret).fill(0);
      } else {
        const prepared = ml_kem768.prepare(key);
        prepared.clean();
      }
    }
  } catch {
    throw new AppError("invalid_input", 400, "VLESS 加密配置无效。");
  }
}

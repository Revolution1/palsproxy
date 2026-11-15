import { managedMemberCapacity, usesMemberPorts } from "@palsproxy/contracts";
import { AppError } from "./errors.ts";
import { echNodeKeys } from "../crypto/ech.ts";
import { vlessNodeKeys } from "../crypto/vless-encryption.ts";
import { shadowsocksKeySize } from "@palsproxy/contracts";
import type {
  managedNodeSettingsSchema,
  privateNodeConfigSchema,
  z,
} from "@palsproxy/contracts";
import { randomToken } from "./auth.ts";
// Shared by owner changes and Agent-driven audience reconciliation.
export function memberCredential(
  protocol: z.infer<typeof managedNodeSettingsSchema>["protocol"],
): string {
  return protocol === "vmess" || protocol === "vless"
    ? crypto.randomUUID()
    : randomToken();
}

/** Retain the complete identity through owner edits and audience reconciliation. */
export function memberIdentity(
  settings: z.infer<typeof managedNodeSettingsSchema>,
  memberId: string,
  previous?: z.infer<typeof privateNodeConfigSchema>["members"][number],
): z.infer<typeof privateNodeConfigSchema>["members"][number] {
  const protocol = settings.protocol;
  if (previous && previous.member_id === memberId) return { ...previous };
  return {
    ...(protocol === "tuic" ? { uuid: crypto.randomUUID() } : {}),
    member_id: memberId,
    password:
      settings.protocol === "shadowsocks" &&
      shadowsocksKeySize(settings.cipher) > 0
        ? randomShadowsocksKey(settings.cipher)
        : memberCredential(protocol),
    ...(protocol === "naive" ||
    protocol === "mieru" ||
    protocol === "http" ||
    protocol === "socks"
      ? { username: randomToken() }
      : {}),
  };
}

function randomShadowsocksKey(cipher: string): string {
  const bytes = crypto.getRandomValues(
    new Uint8Array(shadowsocksKeySize(cipher)),
  );
  return btoa(String.fromCharCode(...bytes));
}
export async function privateNodeKeys(
  settings: z.infer<typeof managedNodeSettingsSchema>,
  previous?: z.infer<typeof privateNodeConfigSchema>,
) {
  const ech =
    "ech" in settings && settings.ech
      ? await echNodeKeys(
          settings.ech,
          previous &&
            "ech" in previous.settings &&
            previous.settings.ech &&
            previous.ech_server_keys &&
            previous.ech_config_list
            ? {
                settings: previous.settings.ech,
                keys: {
                  ech_server_keys: previous.ech_server_keys,
                  ech_config_list: previous.ech_config_list,
                },
              }
            : undefined,
        )
      : {};
  const encryption = { ...(await vlessNodeKeys(settings, previous)), ...ech };
  if (
    (settings.protocol === "vless" || settings.protocol === "trojan") &&
    settings.security === "reality"
  ) {
    if (
      previous?.settings.protocol === settings.protocol &&
      previous.settings.security === "reality" &&
      previous.reality_private_key &&
      previous.reality_public_key
    )
      return {
        ...encryption,
        reality_private_key: previous.reality_private_key,
        reality_public_key: previous.reality_public_key,
      };
    const pair = (await crypto.subtle.generateKey("X25519", true, [
      "deriveBits",
    ])) as CryptoKeyPair;
    const key = await crypto.subtle.exportKey("jwk", pair.privateKey);
    if (!key.d || !key.x)
      throw new Error("Unable to generate Reality identity");
    return {
      ...encryption,
      reality_private_key: key.d,
      reality_public_key: key.x,
    };
  }
  if (
    (settings.protocol === "hysteria" || settings.protocol === "hysteria2") &&
    settings.obfs_enabled
  ) {
    const retained =
      previous?.settings.protocol === settings.protocol &&
      previous.settings.obfs_enabled
        ? previous.obfs_password
        : undefined;
    return { ...encryption, obfs_password: retained ?? randomToken() };
  }
  if (
    settings.protocol !== "shadowsocks" ||
    usesMemberPorts(settings) ||
    !shadowsocksKeySize(settings.cipher)
  )
    return encryption;
  const retained =
    previous?.settings.protocol === "shadowsocks" &&
    previous.settings.cipher === settings.cipher
      ? previous.server_key
      : undefined;
  return {
    ...encryption,
    server_key: retained ?? randomShadowsocksKey(settings.cipher),
  };
}

/** One identity allocation path for owner edits and machine-driven reconciliation.
 * Retain occupied slots before admitting newcomers; never generate pending credentials. */
export function allocateNodeMembers(
  settings: z.infer<typeof managedNodeSettingsSchema>,
  desired: readonly string[],
  retained: ReadonlyMap<
    string,
    z.infer<typeof privateNodeConfigSchema>["members"][number]
  > = new Map(),
  priorityMemberId?: string,
): Pick<
  z.infer<typeof privateNodeConfigSchema>,
  "members" | "pending_member_ids"
> {
  const ids = [...desired].sort();
  if (ids.length > 1000 || new Set(ids).size !== ids.length)
    throw new AppError("invalid_input", 400, "节点成员无效。");
  const capacity = managedMemberCapacity(settings);
  if (capacity === null)
    return {
      members: ids.map((id) => memberIdentity(settings, id, retained.get(id))),
    };
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 64)
    throw new AppError("invalid_input", 400, "节点端口容量无效。");
  const slots = new Map<string, number>(),
    occupied = new Set<number>();
  for (const id of ids) {
    const previous = retained.get(id);
    if (!previous) continue;
    const slot = previous.port_offset;
    if (slot === undefined || !Number.isInteger(slot) || slot < 0 || slot >= 64)
      throw new AppError(
        "node_configuration_unavailable",
        409,
        "成员端口配置无效。",
      );
    if (slot < capacity) {
      if (occupied.has(slot))
        throw new AppError(
          "node_configuration_unavailable",
          409,
          "成员端口配置重复。",
        );
      slots.set(id, slot);
      occupied.add(slot);
    }
  }
  const waiting = ids
    .filter((id) => !slots.has(id))
    .sort(
      (a, b) =>
        Number(retained.has(b)) - Number(retained.has(a)) ||
        Number(b === priorityMemberId) - Number(a === priorityMemberId) ||
        a.localeCompare(b),
    );
  for (const id of waiting) {
    let slot = 0;
    while (occupied.has(slot)) slot++;
    if (slot === capacity) continue;
    slots.set(id, slot);
    occupied.add(slot);
  }
  return {
    members: ids
      .filter((id) => slots.has(id))
      .map((id) => ({
        ...memberIdentity(settings, id, retained.get(id)),
        port_offset: slots.get(id)!,
      })),
    ...(slots.size < ids.length
      ? { pending_member_ids: ids.filter((id) => !slots.has(id)) }
      : {}),
  };
}

import { hexToBytes } from "@noble/hashes/utils.js";
import {
  managedMemberCapacity,
  shadowsocksKeySize,
  type privateNodeConfigSchema,
  type z,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { digest } from "./setup.ts";
import {
  readAccessUsage,
  type AccessUsage,
  type NodeAccess,
} from "../repositories/subscription-access.ts";
import { secretDigest } from "../crypto/secrets.ts";

type Config = z.infer<typeof privateNodeConfigSchema>;

function asUUID(hex: string) {
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    "4" + hex.slice(13, 16),
    "8" + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join("-");
}

// Link tokens never become node passwords. Bind a random per-subscription grant
// to the sealed node membership secret so losing a source grant also invalidates
// derived credentials when that member is re-admitted.
export async function projectAccess(
  env: Bindings,
  config: Config,
  grants: NodeAccess[],
): Promise<Config> {
  const settings = config.settings;
  const capacity = managedMemberCapacity(settings);
  const seeds = new Map(config.members.map((m) => [m.member_id, m.password]));
  const owners: Record<string, string[]> = Object.fromEntries(
    config.members.map((m) => [m.member_id, []]),
  );
  const eligible = grants.filter(
    (g) => seeds.has(g.member_id) && (capacity === null || g.slot < capacity),
  );
  const members = await Promise.all(
    eligible.map(async (g) => {
      owners[g.member_id].push(g.access_id);
      const derive = (purpose: string) =>
        secretDigest(
          env.DATA_ENCRYPTION_KEY,
          JSON.stringify([
            "managed-access-v1",
            config.node_id,
            g.member_id,
            g.access_id,
            g.generation,
            seeds.get(g.member_id),
            purpose,
          ]),
        );
      const password = await derive("password");
      const size =
        settings.protocol === "shadowsocks"
          ? shadowsocksKeySize(settings.cipher)
          : 0;
      return {
        member_id: g.access_id,
        password:
          settings.protocol === "vless" || settings.protocol === "vmess"
            ? asUUID(password)
            : size
              ? btoa(
                  String.fromCharCode(...hexToBytes(password).slice(0, size)),
                )
              : password,
        ...(capacity === null ? {} : { port_offset: g.slot }),
        ...(settings.protocol === "tuic"
          ? { uuid: asUUID(await derive("uuid")) }
          : {}),
        ...(["naive", "mieru", "http", "socks"].includes(settings.protocol)
          ? { username: await derive("username") }
          : {}),
      };
    }),
  );
  return { ...config, members, access_owners: owners };
}

export function reference(row: AccessUsage) {
  return digest("subscription/" + row.node_id + "/" + row.subscription_id).then(
    (hash) => hash.slice(0, 10),
  );
}

export async function managedUsage(
  env: Bindings,
  p: import("./principal.ts").Principal,
  id: string,
) {
  const rows = await readAccessUsage(env, p, id, null);
  return Promise.all(
    rows.map(async (row) => {
      const age = row.last_received_at
        ? Date.now() - Date.parse(row.last_received_at)
        : Infinity;
      const state =
        !(age >= 0 && age <= 90000) ||
        (row.core_state !== "running" &&
          !(row.core_state === "stopped" && !row.eligible))
          ? "unconfirmed"
          : (row.applied_revision ?? -1) <
              Math.max(row.changed_revision, row.desired_revision)
            ? "pending"
            : !row.current
              ? "removed"
              : row.enabled && !row.eligible
                ? "unavailable"
                : "synced";
      return {
        reference: await reference(row),
        node: row.node_name,
        charged_up:row.charged_up,charged_down:row.charged_down,
        up: row.up,
        down: row.down,
        sampled_at: row.sampled_at,
        state,
      };
    }),
  );
}

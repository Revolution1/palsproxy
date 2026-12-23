import ipaddr from "ipaddr.js";
import { Reader, type CountryResponse } from "mmdb-lib-uint8array";
import type { Source } from "@palsproxy/contracts";
import { nodeLabelRegion } from "@palsproxy/subscriptions/selection";

// This digest is verified against the bundled Data module by the snapshot tests.
export const countryDatabaseVersion =
  "160d733ce6bed680c82f69831b18e9bdc4d94fbe3afbaa6a284f0888c492fae2";
let reader: Reader<CountryResponse> | undefined;
async function countryDatabase() {
  if (!reader) {
    const { default: bytes } = await import("./server-country-ipv4.bin");
    reader ??= new Reader<CountryResponse>(new Uint8Array(bytes));
  }
  return reader;
}

// Only store one index per distinct address, inside the sealed snapshot. The
// index refers to that snapshot's nodes. Never use the new input order as a key.
export type EntryRegions = {
  version: string;
  results: [number, string | null][];
};
type Addresses = readonly { server: string }[];

export async function addEntryRegions(
  rows: Source["nodes"],
  nodes: Addresses,
  previous: { nodes: Addresses; geoip?: EntryRegions },
  load: () => Promise<{
    get(ip: string): { country?: { iso_code: string } } | null;
  }> = countryDatabase,
): Promise<EntryRegions | undefined> {
  const pending = new Map<string, number[]>();
  for (const [i, row] of rows.entries()) {
    const { server } = nodes[i];
    // Four-part decimal is canonical. Skip hostnames and IPv6 without DNS.
    if (
      !/^[\d.]+$/.test(server) ||
      row.metadata?.region ||
      !ipaddr.IPv4.isValidFourPartDecimal(server) ||
      nodeLabelRegion(row.name, row.upstream_groups) !== undefined ||
      ipaddr.IPv4.parse(server).range() !== "unicast"
    )
      continue;
    const indices = pending.get(server) ?? [];
    indices.push(i);
    pending.set(server, indices);
  }
  if (!pending.size) return;

  const results: EntryRegions["results"] = [];
  function record(ip: string, country: string | null) {
    const indices = pending.get(ip);
    if (!indices) return;
    if (country) for (const index of indices) rows[index].ip_region = country;
    results.push([indices[0], country]);
    pending.delete(ip);
  }
  if (previous.geoip?.version === countryDatabaseVersion) {
    for (const [index, code] of previous.geoip.results)
      record(previous.nodes[index].server, code);
  }
  if (pending.size) {
    try {
      const db = await load();
      for (const ip of pending.keys()) {
        const code = db.get(ip)?.country?.iso_code;
        record(
          ip,
          code && /^[A-Z]{2}$/.test(code) && code !== "ZZ" ? code : null,
        );
      }
    } catch {
      // Keep valid hits. Never cache a loading or decoding failure as a miss.
    }
  }
  if (results.length) return { version: countryDatabaseVersion, results };
}

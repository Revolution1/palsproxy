import {
  certificateTXTNameSchema,
  certificateTXTValueSchema,
  certificateTXTRecordSchema,
  certificateTXTComment,
  reconcileCertificateTXT,
} from "../domain/certificate-txt.ts";
import {
  parseDNSMutation,
  reconcileDNSMutation,
} from "../domain/dns-mutation-recovery.ts";
import {
  dnsCreationSchema,
  dnsRecordOwnershipSchema,
  dnsOperationComment,
  reconcileDNSCreation,
} from "../domain/dns-creation-recovery.ts";
import { createClient } from "cloudflare/tree-shakable";
import type { ClientOptions } from "cloudflare/client";
import { APIError } from "cloudflare/core/error";
import { BaseZones } from "cloudflare/resources/zones/zones";
import { BaseRecords } from "cloudflare/resources/dns/records";
const createDNSClient = (options: ClientOptions) =>
  createClient({ ...options, resources: [BaseZones, BaseRecords] });
import type { RecordBatchParams } from "cloudflare/resources/dns/records";
import { z } from "@palsproxy/contracts";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { dnsChangeInputSchema } from "../domain/dns-change-plan.ts";

const id = z.string().regex(/^[a-f0-9]{32}$/);
const nameSchema = z.hostname().transform((value) => value.toLowerCase());
const grantSchema = z
  .object({
    token: z.string().min(1).max(512),
    zone_id: id,
    zone_name: nameSchema,
    names: z.array(nameSchema).min(1).max(100),
    ownership: dnsRecordOwnershipSchema.optional(),
  })
  .strict();
const addressSchema = z
  .object({
    name: nameSchema,
    type: z.enum(["A", "AAAA"]),
    content: z.string(),
    ttl: z.union([z.literal(1), z.number().int().min(60).max(86400)]),
    proxied: z.literal(false),
  })
  .strict()
  .refine(
    (row) =>
      (row.type === "A" ? z.ipv4() : z.ipv6()).safeParse(row.content).success,
  );
const providerNameSchema = z.union([nameSchema, certificateTXTNameSchema]);
const beforeSchema = dnsChangeInputSchema.shape.current.element.extend({
  id,
  name: providerNameSchema,
});
const changesSchema = z
  .array(
    z.discriminatedUnion("action", [
      z.object({ action: z.literal("create"), after: addressSchema }).strict(),
      z
        .object({
          action: z.literal("update"),
          before: beforeSchema,
          after: addressSchema,
        })
        .strict(),
      z.object({ action: z.literal("delete"), before: beforeSchema }).strict(),
    ]),
  )
  .min(1)
  .max(64);
const providerRecord = z
  .object({
    id,
    name: providerNameSchema,
    type: z.string().min(1),
    content: z.string().max(4096),
    ttl: z.number().int().positive(),
    proxied: z.boolean().optional(),
    modified_on: z.string().nullable().optional(),
    comment: z.string().nullable().optional(),
    comment_modified_on: z.string().nullable().optional(),
    tags: z.array(z.string()).optional(),
    tags_modified_on: z.string().nullable().optional(),
    settings: z.record(z.string(), z.unknown()).optional(),
    meta: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();
const infoSchema = z.object({
  page: z.number().int().positive(),
  per_page: z.number().int().positive().max(100),
  count: z.number().int().nonnegative().max(100),
  total_count: z.number().int().nonnegative().max(1000),
  total_pages: z.number().int().nonnegative().max(10),
});
export class DNSProviderError extends Error {
  readonly code:
    | "access_denied"
    | "rate_limited"
    | "unavailable"
    | "invalid_response"
    | "outcome_unknown";
  constructor(code: DNSProviderError["code"]) {
    super(code);
    this.code = code;
  }
}
// Only server-verified grants may construct this adapter. It does not grant API access.
export class CloudflareDNS {
  readonly #grant: z.infer<typeof grantSchema>;
  readonly #client: ReturnType<typeof createDNSClient>;
  constructor(raw: z.infer<typeof grantSchema>, fetcher: typeof fetch = fetch) {
    this.#grant = grantSchema.parse(raw);
    if (
      this.#grant.names.some(
        (name) =>
          name !== this.#grant.zone_name &&
          !name.endsWith("." + this.#grant.zone_name),
      )
    )
      throw new DNSProviderError("access_denied");
    this.#client = createDNSClient({
      apiToken: this.#grant.token,
      apiKey: null,
      apiEmail: null,
      userServiceKey: null,
      baseURL: "https://api.cloudflare.com/client/v4",
      maxRetries: 0,
      timeout: 10000,
      logLevel: "off",
      fetch: async (url, init) => {
        const parsed = new URL(
          typeof url === "string"
            ? url
            : url instanceof URL
              ? url.href
              : url.url,
        );
        if (
          parsed.origin !== "https://api.cloudflare.com" ||
          ![
            "/client/v4/zones/" + this.#grant.zone_id,
            "/client/v4/zones/" + this.#grant.zone_id + "/dns_records",
            "/client/v4/zones/" + this.#grant.zone_id + "/dns_records/batch",
          ].includes(parsed.pathname)
        )
          throw new DNSProviderError("access_denied");
        const signal = AbortSignal.any([
          AbortSignal.timeout(10000),
          ...(init?.signal ? [init.signal] : []),
        ]);
        const response = await fetcher(url, {
          ...init,
          signal,
          redirect: "manual",
        });
        if (response.status >= 300 && response.status < 400) {
          await response.body?.cancel();
          throw new DNSProviderError("invalid_response");
        }
        const reader = response.body?.getReader();
        if (!reader) throw new DNSProviderError("invalid_response");
        const chunks: Uint8Array[] = [];
        let length = 0;
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            length += value.byteLength;
            if (length > 2 * 1024 * 1024)
              throw new DNSProviderError("invalid_response");
            chunks.push(value);
          }
        } finally {
          await reader.cancel().catch(() => {});
        }
        const bytes = new Uint8Array(length);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.length;
        }
        const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes),
          body = JSON.parse(text);
        if (
          response.ok &&
          (body?.success !== true || !Object.hasOwn(body, "result"))
        )
          throw new DNSProviderError("invalid_response");
        return new Response(text, {
          status: response.status,
          headers: { "content-type": "application/json" },
        });
      },
    });
  }
  #name(raw: string) {
    const name = nameSchema.parse(raw);
    if (!this.#grant.names.includes(name))
      throw new DNSProviderError("access_denied");
    return name;
  }
  #error(error: unknown, write = false): never {
    if (error instanceof APIError) {
      if (error.status === 401 || error.status === 403)
        throw new DNSProviderError("access_denied");
      if (error.status === 429) throw new DNSProviderError("rate_limited");
    }
    // Even an invalid successful write response might follow a committed change.
    if (write) throw new DNSProviderError("outcome_unknown");
    if (error instanceof DNSProviderError) throw error;
    throw new DNSProviderError("unavailable");
  }
  async zone(signal?: AbortSignal) {
    try {
      const value = await this.#client.zones.get(
        {
          zone_id: this.#grant.zone_id,
        },
        { signal },
      );
      const zone = z
        .object({
          id,
          name: nameSchema,
          status: z.string(),
          type: z.string().optional(),
        })
        .parse(value);
      if (
        zone.id !== this.#grant.zone_id ||
        zone.name !== this.#grant.zone_name
      )
        throw new DNSProviderError("access_denied");
      return zone;
    } catch (error) {
      return this.#error(error);
    }
  }
  async records(rawName: string) {
    return this.#records(this.#name(rawName), AbortSignal.timeout(15000));
  }
  // Ancestor reads are private and derived only from an authorized target. They
  // never widen the names accepted by records() or submit().
  async #records(
    name: string,
    signal: AbortSignal,
    marker?: { comment: string; ids: Set<string> },
  ) {
    try {
      const rows: z.infer<typeof beforeSchema>[] = [];
      let expectedTotal: number | undefined;
      for (let page = 1; page <= 10; page++) {
        const result = await this.#client.dns.records.list(
          {
            zone_id: this.#grant.zone_id,
            name: { exact: name },
            page,
            per_page: 100,
            match: "all",
          },
          { signal },
        );
        const info = infoSchema.parse(result.result_info);
        if (
          info.page !== page ||
          info.count !== result.result.length ||
          (expectedTotal !== undefined && info.total_count !== expectedTotal)
        )
          throw new DNSProviderError("invalid_response");
        expectedTotal = info.total_count;
        for (const raw of result.result) {
          const row = providerRecord.parse(raw);
          if (row.name !== name) throw new DNSProviderError("invalid_response");
          if (marker && row.comment === marker.comment) marker.ids.add(row.id);
          rows.push(
            beforeSchema.parse({
              id: row.id,
              name: row.name,
              type: row.type,
              content: row.content,
              ttl: row.ttl,
              proxied: row.proxied ?? false,
              version: bytesToHex(
                sha256(
                  new TextEncoder().encode(
                    JSON.stringify([
                      row.modified_on,
                      row.comment,
                      row.comment_modified_on,
                      row.tags,
                      row.tags_modified_on,
                      row.settings,
                      row.meta,
                    ]),
                  ),
                ),
              ),
            }),
          );
        }
        if (
          new Set(rows.map((row) => row.id)).size !== rows.length ||
          rows.length > info.total_count
        )
          throw new DNSProviderError("invalid_response");
        if (page >= info.total_pages) {
          if (rows.length !== info.total_count)
            throw new DNSProviderError("invalid_response");
          return rows;
        }
        if (!result.result.length)
          throw new DNSProviderError("invalid_response");
      }
      throw new DNSProviderError("invalid_response");
    } catch (error) {
      return this.#error(error);
    }
  }
  // Provider-side evidence only, not proof of public delegation or propagation.
  // Re-read this snapshot immediately before submitting a confirmed preview.
  async authoritySnapshot(rawName: string) {
    return this.#authoritySnapshot(this.#name(rawName));
  }
  async #authoritySnapshot(name: string) {
    const signal = AbortSignal.timeout(15000);
    const zone = await this.zone(signal);
    if (zone.status !== "active" || zone.type !== "full")
      return { state: "blocked" as const, reason: "unsupported_zone" as const };
    const ancestry: {
      name: string;
      records: z.infer<typeof beforeSchema>[];
    }[] = [];
    let current = name;
    while (true) {
      const records = await this.#records(current, signal);
      // Apex NS identifies this zone, whereas NS below it delegates away.
      // DNAME at an ancestor redirects descendants, not the owner name itself.
      ancestry.push({
        name: current,
        records: records
          .filter(
            (row) =>
              (row.type === "NS" && current !== zone.name) ||
              (row.type === "DNAME" && current !== name),
          )
          .sort((a, b) => a.id.localeCompare(b.id)),
      });
      if (current === zone.name) break;
      current = current.slice(current.indexOf(".") + 1);
    }
    const fingerprint = bytesToHex(
      sha256(
        new TextEncoder().encode(JSON.stringify({ zone, name, ancestry })),
      ),
    );
    const conflicts = ancestry.flatMap((entry) =>
      entry.records.map((row) => ({
        name: entry.name,
        type: row.type,
        id: row.id,
      })),
    );
    return {
      state: conflicts.length ? ("blocked" as const) : ("eligible" as const),
      fingerprint,
      conflicts,
    };
  }
  // Read-only recovery: a missing result is never permission to repeat a write.
  async recoverCreation(
    rawName: string,
    operationId: string,
    desired: unknown,
  ) {
    const name = this.#name(rawName),
      marker = {
        comment: dnsOperationComment(operationId, this.#grant.ownership),
        ids: new Set<string>(),
      };
    const proposal = dnsCreationSchema.parse(desired);
    if (proposal.some((row) => row.name !== name))
      throw new DNSProviderError("access_denied");
    const records = await this.#records(
      name,
      AbortSignal.timeout(15000),
      marker,
    );
    return reconcileDNSCreation(proposal, records, marker.ids);
  }
  async recoverMutation(
    rawName: string,
    operationId: string,
    rawIntent: unknown,
  ) {
    const name = this.#name(rawName);
    const proposal = parseDNSMutation(rawIntent);
    if (proposal.name !== name) throw new DNSProviderError("access_denied");
    const marker = {
      comment: dnsOperationComment(operationId, this.#grant.ownership),
      ids: new Set<string>(),
    };
    const records = await this.#records(
      name,
      AbortSignal.timeout(15000),
      marker,
    );
    return reconcileDNSMutation(proposal, records, marker.ids);
  }
  // Caller must persist intent, lock the binding, recheck authorization/version and
  // compare fresh records with the confirmed preview before this one-shot submission.
  async submit(rawName: string, rawChanges: unknown, operationId?: string) {
    const name = this.#name(rawName),
      changes = changesSchema.parse(rawChanges);
    const creates = changes.some((change) => change.action === "create");
    if (creates && !operationId) throw new DNSProviderError("access_denied");
    const comment = operationId ? dnsOperationComment(operationId, this.#grant.ownership) : undefined;
    const ids = new Set<string>();
    const batch: RecordBatchParams = {
      zone_id: this.#grant.zone_id,
      deletes: [],
      patches: [],
      posts: [],
    };
    for (const change of changes) {
      if ("before" in change) {
        if (
          change.before.name !== name ||
          !["A", "AAAA"].includes(change.before.type) ||
          ids.has(change.before.id)
        )
          throw new DNSProviderError("access_denied");
        ids.add(change.before.id);
      }
      if ("after" in change && change.after.name !== name)
        throw new DNSProviderError("access_denied");
      if (change.action === "delete")
        batch.deletes!.push({ id: change.before.id });
      else if (change.action === "update") {
        if (change.before.type !== change.after.type)
          throw new DNSProviderError("access_denied");
        batch.patches!.push({ id: change.before.id, ...change.after });
      } else batch.posts!.push({ ...change.after, comment });
    }
    try {
      const result = await this.#client.dns.records.batch(batch);
      const receipt = z
        .object({
          deletes: z.array(z.object({ id })).optional(),
          patches: z.array(z.object({ id })).optional(),
          posts: z.array(z.object({ id })).optional(),
        })
        .parse(result);
      for (const key of ["deletes", "patches", "posts"] as const) {
        if ((receipt[key]?.length ?? 0) !== batch[key]!.length)
          throw new DNSProviderError("invalid_response");
      }
      const ids = {
        created: (receipt.posts ?? []).map((row) => row.id),
        updated: (receipt.patches ?? []).map((row) => row.id),
        deleted: (receipt.deletes ?? []).map((row) => row.id),
      };
      const allIds = [...ids.created, ...ids.updated, ...ids.deleted];
      if (new Set(allIds).size !== allIds.length)
        throw new DNSProviderError("invalid_response");
      for (const [returned, expected] of [
        [ids.updated, batch.patches!.map((row) => row.id)],
        [ids.deleted, batch.deletes!.map((row) => row.id)],
      ]) {
        if (returned.some((value) => !expected.includes(value)))
          throw new DNSProviderError("invalid_response");
      }
      return { state: "accepted" as const, ids };
    } catch (error) {
      return this.#error(error, true);
    }
  }
  #certificateName(rawServerName: string) {
    const server = this.#name(rawServerName);
    return certificateTXTNameSchema.parse("_acme-challenge." + server);
  }
  async certificateTXTSnapshot(rawServerName: string, operationId: string) {
    const name = this.#certificateName(rawServerName);
    const marker = {
      comment: certificateTXTComment(operationId),
      ids: new Set<string>(),
    };
    const authority = await this.#authoritySnapshot(name);
    if (authority.state !== "eligible")
      throw new DNSProviderError("access_denied");
    const records = await this.#records(
      name,
      AbortSignal.timeout(15000),
      marker,
    );
    return { name, records, marked: marker.ids };
  }
  async recoverCertificateTXT(
    rawServerName: string,
    value: string,
    operationId: string,
  ) {
    certificateTXTValueSchema.parse(value);
    const snapshot = await this.certificateTXTSnapshot(
      rawServerName,
      operationId,
    );
    return reconcileCertificateTXT(
      snapshot.name,
      value,
      snapshot.records,
      snapshot.marked,
    );
  }
  // The caller must durably claim the operation and refresh CA/current grants.
  // A missing recovery result does NOT authorize another submission.
  async createCertificateTXT(
    rawServerName: string,
    value: string,
    operationId: string,
    beforeSubmit?: () => Promise<void>,
  ) {
    certificateTXTValueSchema.parse(value);
    const snapshot = await this.certificateTXTSnapshot(
      rawServerName,
      operationId,
    );
    if (
      reconcileCertificateTXT(
        snapshot.name,
        value,
        snapshot.records,
        snapshot.marked,
      ).state !== "missing"
    )
      throw new DNSProviderError("access_denied");
    await beforeSubmit?.();
    try {
      const result = await this.#client.dns.records.batch({
        zone_id: this.#grant.zone_id,
        posts: [
          {
            type: "TXT",
            name: snapshot.name,
            content: value,
            ttl: 60,
            comment: certificateTXTComment(operationId),
          },
        ],
      });
      const receipt = z
        .object({
          posts: z.array(z.object({ id })).length(1),
          patches: z.array(z.unknown()).max(0).optional(),
          puts: z.array(z.unknown()).max(0).optional(),
          deletes: z.array(z.unknown()).max(0).optional(),
        })
        .parse(result);
      return { state: "accepted" as const, id: receipt.posts[0].id };
    } catch (error) {
      return this.#error(error, true);
    }
  }
  // Delete only the exact recorded ID, value, metadata fingerprint and marker.
  // Provider API has no compare-and-delete; external races remain possible.
  async deleteCertificateTXT(
    rawServerName: string,
    value: string,
    operationId: string,
    rawBefore: unknown,
    beforeSubmit?: () => Promise<void>,
  ) {
    certificateTXTValueSchema.parse(value);
    const before = certificateTXTRecordSchema.parse(rawBefore);
    const snapshot = await this.certificateTXTSnapshot(
      rawServerName,
      operationId,
    );
    if (before.name !== snapshot.name)
      throw new DNSProviderError("access_denied");
    const result = reconcileCertificateTXT(
      snapshot.name,
      value,
      snapshot.records,
      snapshot.marked,
    );
    if (!snapshot.records.some((row) => row.id === before.id)) {
      // The original record is gone; never delete a replacement with a new ID.
      return { state: "absent" as const };
    }
    if (
      result.state !== "found" ||
      JSON.stringify(result.record) !== JSON.stringify(before)
    )
      throw new DNSProviderError("access_denied");
    await beforeSubmit?.();
    try {
      const result = await this.#client.dns.records.batch({
        zone_id: this.#grant.zone_id,
        deletes: [{ id: before.id }],
      });
      const receipt = z
        .object({
          deletes: z.array(z.object({ id })).length(1),
          posts: z.array(z.unknown()).max(0).optional(),
          patches: z.array(z.unknown()).max(0).optional(),
          puts: z.array(z.unknown()).max(0).optional(),
        })
        .parse(result);
      if (receipt.deletes[0].id !== before.id)
        throw new DNSProviderError("invalid_response");
      return { state: "accepted" as const };
    } catch (error) {
      return this.#error(error, true);
    }
  }
}

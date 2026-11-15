import type { DNSResult } from "@palsproxy/contracts";
import { z } from "@palsproxy/contracts";
import ipaddr from "ipaddr.js";
const hostname = z
  .string()
  .max(253)
  .regex(
    /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/,
  );
const name = (value: string) => value.toLowerCase().replace(/\.$/, "");
const responseSchema = z.object({
  Status: z.number().int().min(0).max(65535),
  TC: z.boolean(),
  AD: z.boolean(),
  CD: z.boolean(),
  Question: z
    .array(z.object({ name: z.string().max(254), type: z.number().int() }))
    .length(1),
  Answer: z
    .array(
      z.object({
        name: z.string().max(254),
        type: z.number().int(),
        TTL: z.number().int().min(0).max(4294967295),
        data: z.string().max(1024),
      }),
    )
    .max(256)
    .optional(),
});
/** Fixed public resolver only: no user-supplied URLs, redirects or target connections. */
export class DNSResolver {
  readonly fetcher: typeof fetch;
  constructor(fetcher: typeof fetch = fetch) {
    this.fetcher = (...args) => fetcher(...args);
  }
  async resolve(domain: string): Promise<DNSResult[]> {
    domain = name(domain);
    if (!hostname.safeParse(domain).success || ipaddr.isValid(domain))
      throw new Error("invalid DNS name");
    return Promise.all([this.query(domain, "A"), this.query(domain, "AAAA")]);
  }
  private async query(domain: string, type: "A" | "AAAA"): Promise<DNSResult> {
    const fail = (error: DNSResult["error"]): DNSResult => ({
      type,
      state: "error",
      dnssec_verified: false,
      records: [],
      error,
    });
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 5000);
    try {
      const url = new URL("https://cloudflare-dns.com/dns-query");
      url.searchParams.set("name", domain);
      url.searchParams.set("type", type);
      const response = await this.fetcher(url, {
        headers: { Accept: "application/dns-json" },
        redirect: "manual",
        signal: controller.signal,
      });
      if (!response.ok) {
        await response.body?.cancel();
        return fail("resolver_failed");
      }
      const reader = response.body?.getReader();
      if (!reader) return fail("invalid_response");
      let text = "",
        size = 0;
      const decoder = new TextDecoder("utf-8", { fatal: true });
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 65536) return fail("invalid_response");
          text += decoder.decode(value, { stream: true });
        }
        text += decoder.decode();
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      let data;
      try {
        data = responseSchema.parse(JSON.parse(text));
      } catch {
        return fail("invalid_response");
      }
      const code = type === "A" ? 1 : 28;
      if (
        data.TC ||
        data.CD ||
        name(data.Question[0].name) !== domain ||
        data.Question[0].type !== code
      )
        return fail("invalid_response");
      if (data.Status === 3)
        return {
          type,
          state: "nxdomain",
          dnssec_verified: data.AD,
          records: [],
          error: null,
        };
      if (data.Status !== 0) return fail("resolver_failed");
      const answers = data.Answer ?? [],
        seen = new Set<string>();
      let owner = domain;
      // Follow only the returned CNAME chain; reject loops and contradictory aliases.
      for (let depth = 0; ; depth++) {
        if (seen.has(owner) || depth > 16) return fail("invalid_response");
        seen.add(owner);
        const aliases = answers.filter(
          (a) => a.type === 5 && name(a.name) === owner,
        );
        if (!aliases.length) break;
        const targets = new Set(aliases.map((a) => name(a.data)));
        if (
          targets.size !== 1 ||
          !hostname.safeParse([...targets][0]).success ||
          answers.some((a) => a.type === code && name(a.name) === owner)
        )
          return fail("invalid_response");
        owner = [...targets][0];
      }
      const records = new Map<string, number>();
      for (const answer of answers.filter((a) => a.type === code)) {
        if (
          name(answer.name) !== owner ||
          !(type === "A" ? z.ipv4() : z.ipv6()).safeParse(answer.data).success
        )
          return fail("invalid_response");
        const address = ipaddr.parse(answer.data).toString();
        records.set(
          address,
          Math.min(records.get(address) ?? Infinity, answer.TTL),
        );
      }
      return {
        type,
        state: records.size ? "resolved" : "no_records",
        dnssec_verified: data.AD,
        records: [...records].map(([address, ttl]) => ({ address, ttl })),
        error: null,
      };
    } catch {
      return fail("resolver_failed");
    } finally {
      clearTimeout(timer);
    }
  }
}

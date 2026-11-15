import { z, certificateTXTVisibilitySchema } from "@palsproxy/contracts";
import { certificateTXTNameSchema, certificateTXTValueSchema } from "../domain/certificate-txt.ts";

const responseSchema = z.object({
  Status: z.number().int().min(0).max(65535), TC: z.boolean(), AD: z.boolean(), CD: z.boolean(),
  Question: z.array(z.object({ name: z.string().max(254), type: z.number().int() })).length(1),
  Answer: z.array(z.object({ name: z.string().max(254), type: z.number().int(), TTL: z.number().int().min(0).max(4294967295), data: z.string().max(4096) })).max(256).optional(),
});
const canonical = (name: string) => name.toLowerCase().replace(/\.$/, "");

/** Fixed public resolver, no endpoint or DNS delegation supplied by members. */
export class CertificateTXTResolver {
  readonly fetcher: typeof fetch;
  constructor(fetcher: typeof fetch = fetch) { this.fetcher = (...args) => fetcher(...args); }
  async observe(rawName: string, rawValue: string, signal?: AbortSignal) {
    const name = certificateTXTNameSchema.parse(rawName), value = certificateTXTValueSchema.parse(rawValue);
    const result = (state: "visible" | "missing" | "alias" | "unavailable", ttl = 0, dnssec = false) => certificateTXTVisibilitySchema.parse({ state, observed_at: Math.floor(Date.now() / 1000), ttl, dnssec_verified: dnssec });
    const url = new URL("https://cloudflare-dns.com/dns-query");
    url.searchParams.set("name", name); url.searchParams.set("type", "TXT");
    const controller = new AbortController(), abort = () => controller.abort();
    const timer = setTimeout(abort, 5000);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      controller.signal.throwIfAborted();
      const response = await this.fetcher(url, { headers: { accept: "application/dns-json" }, redirect: "manual", signal: controller.signal });
      reader = response.body?.getReader();
      if (!response.ok || response.redirected || !reader || (response.url && response.url !== url.href)) return result("unavailable");
      const decoder = new TextDecoder("utf-8", { fatal: true });
      let text = "", size = 0;
      for (;;) {
        const next = await reader.read(); if (next.done) break;
        size += next.value.byteLength; if (size > 65536) return result("unavailable");
        text += decoder.decode(next.value, { stream: true });
      }
      text += decoder.decode();
      const data = responseSchema.parse(JSON.parse(text));
      if (data.TC || data.CD || data.Question[0].type !== 16 || canonical(data.Question[0].name) !== name) return result("unavailable");
      const answers = data.Answer ?? [];
      if (answers.some(answer => answer.type === 5 || answer.type === 39)) return result("alias");
      if (data.Status !== 0 && data.Status !== 3) return result("unavailable");
      if (data.Status === 3) return answers.length ? result("unavailable") : result("missing");
      const matches = answers.filter(answer => answer.type === 16 && canonical(answer.name) === name && answer.data === JSON.stringify(value));
      // Managed DNS-01 values are one 43-byte ASCII TXT string. Do not guess at
      // arbitrary presentation escapes or concatenate distinct DNS records.
      return matches.length ? result("visible", Math.min(...matches.map(answer => answer.TTL)), data.AD) : result("missing");
    } catch { return result("unavailable"); }
    finally {
      clearTimeout(timer); signal?.removeEventListener("abort", abort);
      await reader?.cancel().catch(() => {}); reader?.releaseLock();
    }
  }
}

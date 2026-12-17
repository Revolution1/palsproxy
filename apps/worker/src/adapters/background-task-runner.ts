import type {
  DurableObjectState,
} from "@cloudflare/workers-types";
import { DiagnosticRelay,relayOrigin } from "./diagnostic-relay.ts";
import type { Bindings } from "../types.ts";
import { backgroundLane } from "../domain/background-schedule.ts";
import { runBackgroundTask } from "../services/background-tasks.ts";

/** SQLite-backed platform execution only. The selected database owns durable business progress;
 * scheduling and the in-memory log relay use disjoint object names.
 */
export class BackgroundTaskRunner {
  readonly env: Bindings;
  private readonly diagnostics = new DiagnosticRelay();
  constructor(_state: DurableObjectState, env: Bindings) {
    this.env = env;
  }
  async fetch(request: Request) {
    if (request.url.startsWith(relayOrigin + "/")) return this.diagnostics.fetch(request);
    if (
      request.method !== "POST" ||
      request.url !== "https://palsproxy-background.internal/run"
    )
      return new Response(null, { status: 404 });
    if (!request.body) return new Response(null, { status: 400 });
    const reader = request.body.getReader();
    let text = "",
      size = 0;
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let event: { cron: string; scheduledTime: number };
    try {
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        size += next.value.byteLength;
        if (size > 512) return new Response(null, { status: 413 });
        text += decoder.decode(next.value, { stream: true });
      }
      text += decoder.decode();
      const data = JSON.parse(text);
      if (
        !data ||
        typeof data !== "object" ||
        Array.isArray(data) ||
        Object.keys(data).sort().join(",") !== "cron,scheduledTime" ||
        typeof data.cron !== "string" ||
        !Number.isSafeInteger(data.scheduledTime) ||
        data.scheduledTime < 0
      )
        return new Response(null, { status: 400 });
      backgroundLane(data.cron, this.env);
      event = data;
    } catch {
      return new Response(null, { status: 400 });
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    try {
      await runBackgroundTask(event, this.env);
      return new Response(null, { status: 204 });
    } catch {
      // A failed/lost reply never clears a database claim or falls back inline.
      return new Response(null, { status: 503 });
    }
  }
}

import {
  diagnosticAnswerSchema,
  diagnosticTaskSchema,
  type DiagnosticTask,
  type DiagnosticPage,
} from "@palsproxy/contracts";

export const relayOrigin = "https://palsproxy-diagnostics.internal";

// One object per authenticated machine and boot. No storage, cache, alarm or
// background work. The only consumer of a page is the waiting owner request.
export class DiagnosticRelay {
  private pending?: {
    task: DiagnosticTask;
    expires: number;
    complete: (page: DiagnosticPage | null) => void;
  };
  private followUp?: (task: DiagnosticTask | null) => void;

  async fetch(request: Request) {
    const path = request.url.slice(relayOrigin.length);
    if (request.method !== "POST") return new Response(null, { status: 404 });
    if (path === "/hint") {
      const p = this.pending;
      return Response.json(p && p.expires > Date.now() ? p.task : null);
    }
    if (path === "/query") {
      const task = diagnosticTaskSchema.parse(await request.json());
      if (this.pending) return new Response(null, { status: 409 });
      const page = await new Promise<DiagnosticPage | null>((resolve) => {
        const expire = () => complete(null);
        const complete = (value: DiagnosticPage | null) => {
          if (this.pending?.task.id !== task.id) return;
          this.pending = undefined;
          clearTimeout(timer);
          request.signal.removeEventListener("abort", expire);
          resolve(value);
        };
        const timer = setTimeout(expire, 80000);
        this.pending = { task, expires: Date.now() + 80000, complete };
        if (request.signal.aborted) expire();
        else {
          request.signal.addEventListener("abort", expire, { once: true });
          this.followUp?.(task);
        }
      });
      return page ? Response.json(page) : new Response(null, { status: 504 });
    }
    if (path === "/answer") {
      const { id, page } = diagnosticAnswerSchema.parse(await request.json());
      const p = this.pending;
      if (!p || p.task.id !== id || p.expires <= Date.now())
        return new Response(null, { status: 409 });
      p.complete(page);
      // Piggyback the next query on this ACK only while the user is paging.
      const next = await new Promise<DiagnosticTask | null>((resolve) => {
        const finish = (task: DiagnosticTask | null) => {
          clearTimeout(timer);
          this.followUp = undefined;
          resolve(task);
        };
        const timer = setTimeout(() => finish(null), 10000);
        this.followUp = finish;
      });
      return Response.json({ next });
    }
    return new Response(null, { status: 404 });
  }
}

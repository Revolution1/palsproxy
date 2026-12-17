import {
  diagnosticAnswerSchema,
  diagnosticTaskSchema,
  type DiagnosticTask,
  type DiagnosticPage,
} from "@palsproxy/contracts";
import type {
  DurableObjectState,
  WebSocket as Socket,
} from "@cloudflare/workers-types";

export const relayOrigin = "https://palsproxy-diagnostics.internal";

function matches(task: DiagnosticTask, page: DiagnosticPage) {
  if (page.unavailable) return !page.items.length && !page.next;
  let before = task.before;
  for (const item of page.items) {
    if (
      item.at < task.from ||
      item.at >= task.until ||
      (before &&
        (item.at > before.at ||
          (item.at === before.at && item.id >= before.id)))
    )
      return false;
    if (
      (task.filter === "connections" && !item.node_id) ||
      (task.filter === "control" && item.node_id) ||
      (task.filter === "problems" &&
        !/(_failed|_retry|^events_dropped|^update_rolled_back)$/.test(
          item.code,
        ))
    )
      return false;
    before = item;
  }
  return (
    !page.next ||
    (page.items.length > 0 &&
      page.next.at === before?.at &&
      page.next.id === before.id)
  );
}

// One object per authenticated machine and boot. A sleeping object retains
// only its socket. Tasks and pages live only for the owner's pending request.
export class DiagnosticRelay {
  private pending?: {
    task: DiagnosticTask;
    expires: number;
    via?: "socket" | "heartbeat";
    complete: (page: DiagnosticPage | null) => void;
  };
  private followUp?: (task: DiagnosticTask | null) => void;
  private readonly state: DurableObjectState;
  constructor(state: DurableObjectState) {
    this.state = state;
  }

  private open() {
    return this.state.getWebSockets().filter((ws) => ws.readyState === 1);
  }
  private dispatch(ws: Socket) {
    const p = this.pending;
    if (!p || p.via || p.expires <= Date.now()) return;
    p.via = "socket";
    try {
      ws.send(JSON.stringify({ type: "diagnostics.query", task: p.task }));
    } catch {
      p.via = undefined;
      ws.close(1011, "dispatch failed");
    }
  }
  private connect() {
    const { WebSocketPair } =
      globalThis as unknown as typeof import("@cloudflare/workers-types");
    const [client, server] = Object.values(new WebSocketPair());
    const previous = this.open();
    this.state.acceptWebSocket(server);
    for (const ws of previous) ws.close(1000, "replaced");
    this.dispatch(server);
    return new Response(null, {
      status: 101,
      webSocket: client,
    } as ResponseInit);
  }

  async fetch(request: Request) {
    const path = request.url.slice(relayOrigin.length);
    if (
      path === "/connect" &&
      request.method === "GET" &&
      request.headers.get("Upgrade") === "websocket"
    )
      return this.connect();
    if (request.method !== "POST") return new Response(null, { status: 404 });
    if (path === "/hint") {
      const p = this.pending;
      if (!p || p.via || p.expires <= Date.now()) return Response.json(null);
      p.via = "heartbeat";
      return Response.json(p.task);
    }
    if (path === "/query" || path === "/wait" || path === "/auto") {
      const task = diagnosticTaskSchema.parse(await request.json());
      if (this.pending) return new Response(null, { status: 409 });
      const ws = this.open()[0];
      if (!ws && path === "/query") return new Response(null, { status: 412 });
      const timeout = path === "/wait" || !ws ? 80000 : 8000;
      const page = await new Promise<DiagnosticPage | null>((resolve) => {
        const expire = () => complete(null);
        const complete = (value: DiagnosticPage | null) => {
          if (this.pending?.task.id !== task.id) return;
          this.pending = undefined;
          clearTimeout(timer);
          request.signal.removeEventListener("abort", expire);
          resolve(value);
        };
        const timer = setTimeout(expire, timeout);
        this.pending = { task, expires: Date.now() + timeout, complete };
        if (request.signal.aborted) expire();
        else {
          request.signal.addEventListener("abort", expire, { once: true });
          if (ws) this.dispatch(ws);
          else if (this.followUp) {
            this.pending.via = "heartbeat";
            this.followUp(task);
          }
        }
      });
      return page ? Response.json(page) : new Response(null, { status: 504 });
    }
    if (path === "/answer") {
      const { id, page } = diagnosticAnswerSchema.parse(await request.json());
      const p = this.pending;
      if (
        !p?.via ||
        p.task.id !== id ||
        p.expires <= Date.now() ||
        !matches(p.task, page)
      )
        return new Response(null, { status: 409 });
      p.complete(page);
      if (p.via === "socket" || this.open().length)
        return Response.json({ next: null });
      // During heartbeat-only operation a quick follow-up can reuse the ACK.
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

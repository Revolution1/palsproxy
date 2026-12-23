import type {
  DurableObjectState,
  WebSocket as Socket,
  WebSocketPair as Pair,
} from "@cloudflare/workers-types";
import {
  egressCommandSchema,
  maxRefreshEgresses,
  type UpstreamUsage,
} from "@palsproxy/contracts";
import {
  parseSubscription,
  SubscriptionParseError,
} from "@palsproxy/subscriptions/import";
import { SourceFetcher, UpstreamHttpError } from "../adapters/source-fetch.ts";
import type { Bindings } from "../types.ts";
import { AppError } from "../services/errors.ts";
import { pairingCode } from "../services/pairing-code.ts";
import { digest } from "../services/setup.ts";
import { egressError, type Attempt, type Outcome } from "./client.ts";
import { TunnelHTTPS } from "./https.ts";
import { EgressHistory } from "./history.ts";
import type { EgressAudit } from "../repositories/egress-audit.ts";
import module from "./refresh_tls.wasm";

declare const WebSocketPair: typeof Pair;
type Peer = {
  id: string;
  name: string;
  generation: string;
  enabled: boolean;
  token?: string;
  pair?: string;
  expires?: number;
  last_success_at: number | null;
  last_attempt?: { at: number; elapsed_ms: number; error: string | null };
};
type Stream = {
  socket: Socket;
  receive: (message: string | ArrayBuffer) => void;
  abort: () => void;
};
const now = () => Math.floor(Date.now() / 1000);
const unavailable = () => egressError("source_connection_interrupted");

// One SQLite DO per site. Subscription data never enters the registry or logs.
export class RefreshEgress {
  readonly state: DurableObjectState;
  readonly env: Bindings;
  readonly history: EgressHistory;
  readonly peers: Peer[];
  readonly active = new Map<string, Stream>();
  readonly busy = new Set<string>();
  constructor(state: DurableObjectState, env: Bindings) {
    this.state = state;
    this.env = env;
    this.history = new EgressHistory(state, env);
    const sql = state.storage.sql;
    sql.exec(
      "CREATE TABLE IF NOT EXISTS registry(id INTEGER PRIMARY KEY, config TEXT NOT NULL)",
    );
    this.peers = JSON.parse(
      String(
        sql.exec("SELECT config FROM registry WHERE id=1").toArray()[0]
          ?.config ?? "[]",
      ),
    );
  }
  alarm() {
    return this.history.alarm();
  }
  save() {
    this.state.storage.sql.exec(
      "INSERT OR REPLACE INTO registry VALUES(1,?)",
      JSON.stringify(this.peers),
    );
  }
  socket(id: string) {
    return this.state.getWebSockets(id).find((s) => s.readyState === 1);
  }
  disconnect(id: string) {
    this.active.get(id)?.abort();
    for (const socket of this.state.getWebSockets(id)) {
      this.closed(socket);
      socket.close(1000, "Disconnected");
    }
  }
  snapshot(id: string) {
    const index = this.peers.findIndex((p) => p.id === id);
    const peer = this.peers[index];
    return peer
      ? { priority: index + 1, enabled: peer.enabled, paired: !!peer.token }
      : null;
  }
  async manage(raw: { input: unknown; actor_id: string; request_id: string }) {
    const input = egressCommandSchema.parse(raw.input);
    const id = input.action === "add" ? crypto.randomUUID() : input.id;
    const code =
      input.action === "add" || input.action === "rotate"
        ? pairingCode("egress", id)
        : undefined;
    const hash = code && (await digest(code));
    const invalid = () => Response.json({ error: "egress_invalid_server" });
    const before = this.snapshot(id);
    let peer: Peer | undefined;
    if (input.action === "add") {
      if (
        this.peers.length >= maxRefreshEgresses ||
        this.peers.some((p) => p.name === input.name)
      )
        return invalid();
      peer = {
        id,
        name: input.name,
        enabled: true,
        generation: crypto.randomUUID(),
        last_success_at: null,
      };
      this.peers.push(peer);
    } else {
      peer = this.peers.find((p) => p.id === input.id);
      if (!peer) return invalid();
      if (input.action === "promote" || input.action === "remove") {
        this.peers.splice(this.peers.indexOf(peer), 1);
        if (input.action === "promote") this.peers.unshift(peer);
      }
      if (input.action !== "promote") {
        this.disconnect(peer.id);
        peer.generation = crypto.randomUUID();
        peer.enabled = input.action !== "disable";
        delete peer.pair;
        delete peer.expires;
      }
    }
    let pairing;
    if (code && hash) {
      delete peer.token;
      peer.last_success_at = null;
      delete peer.last_attempt;
      peer.pair = hash;
      peer.expires = now() + 600;
      pairing = { id: peer.id, code, expires_at: peer.expires };
    }
    const event: EgressAudit = {
      id: crypto.randomUUID(),
      actor_id: raw.actor_id,
      request_id: raw.request_id,
      resource_id: id,
      created_at: new Date().toISOString(),
      action: "egress." + input.action,
      egress_change: { name: peer.name, before, after: this.snapshot(id) },
    };
    this.state.storage.transactionSync(() => {
      this.save();
      this.history.enqueue(event);
    });
    await this.state.storage.setAlarm(Date.now() + 60000);
    // Successful configuration changes must still return their one-time code
    // if the audit database is offline. The alarm retries the same event.
    try {
      await this.history.deliver(event);
    } catch {
      /* durable retry */
    }
    return Response.json({ ok: true, pairing });
  }
  async connect(request: Request) {
    const id = request.headers.get("X-Device-Id");
    const key = request.headers.get("Authorization") ?? "";
    const code = request.headers.get("X-Pair-Code");
    const deny = () => new Response(null, { status: 403 });
    if (
      !/^Bearer [a-f0-9]{64}$/.test(key) ||
      !id ||
      request.headers.get("Upgrade")?.toLowerCase() !== "websocket"
    )
      return deny();
    const hash = await digest(key.slice(7));
    const pair = code ? await digest(code) : null;
    const peer = this.peers.find((p) => p.id === id && p.enabled);
    if (!peer) return deny();
    if (peer.token !== hash) {
      if (!pair || peer.pair !== pair || !peer.expires || peer.expires <= now())
        return deny();
      this.history.record(id, "paired");
      peer.token = hash;
      delete peer.pair;
      delete peer.expires;
      this.save();
    }
    this.disconnect(id);
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server, [id]);
    server.serializeAttachment(now());
    this.history.record(id, "connected");
    return new Response(null, {
      status: 101,
      webSocket: client,
    } as ResponseInit);
  }
  async fetch(request: Request) {
    const path = new URL(request.url).pathname;
    if (path === "/connect") return this.connect(request);
    if (path === "/manage") return this.manage(await request.json());
    const body = (await request.json()) as Attempt & {
      previous?: string;
      cursor?: string;
    };
    if (path === "/logs")
      return Response.json(this.history.list(body.id, body.cursor));
    if (path === "/list")
      return Response.json({
        items: this.peers.map(
          ({ id, name, enabled, token, last_success_at, last_attempt }) => {
            const socket = enabled ? this.socket(id) : undefined;
            const connected = socket?.deserializeAttachment();
            return {
              id,
              name,
              enabled,
              paired: !!token,
              online: !!socket,
              connected_at: typeof connected === "number" ? connected : null,
              last_success_at,
              last_attempt: last_attempt ?? null,
            };
          },
        ),
      });
    if (path === "/select") {
      const available = this.peers.filter(
        (p) => p.enabled && !this.busy.has(p.id) && this.socket(p.id),
      );
      const chosen =
        available.find((p) => p.id !== body.previous) ?? available[0];
      return Response.json(
        chosen ? { id: chosen.id, generation: chosen.generation } : null,
      );
    }
    if (path === "/run") return Response.json(await this.run(body));
    return new Response(null, { status: 404 });
  }
  async run(input: Attempt & { previous?: string }): Promise<Outcome> {
    const { id, generation } = input;
    const peer = this.peers.find(
      (p) => p.id === id && p.enabled && p.generation === generation,
    );
    const socket = this.socket(id);
    if (!peer || !socket || this.busy.has(id))
      return { error: "source_egress_offline" };
    const previous = input.previous
      ? this.peers.find((p) => p.id === input.previous)
      : this.peers[0];
    if (previous && previous.id !== id)
      this.history.record(id, "failover", { previous: previous.name });
    this.busy.add(id);
    const started = Date.now();
    const current = () =>
      peer.enabled &&
      peer.generation === generation &&
      this.peers.includes(peer);
    // Only stable error codes, never a source identifier or upstream text.
    const record = (error: string | null) => {
      const elapsed_ms = Math.max(0, Date.now() - started);
      this.history.record(id, "fetch", { elapsed_ms, error });
      if (!current()) return;
      const at = now();
      peer.last_attempt = { at, elapsed_ms, error };
      if (!error) peer.last_success_at = at;
      this.save();
    };
    try {
      const adapter = new SourceFetcher(this.env, async (url, init) => {
        if (!current() || socket.readyState !== 1) throw unavailable();
        return this.exchange(
          id,
          socket,
          new URL(String(url)),
          new Headers(init?.headers),
          init?.signal,
        );
      });
      let usage: UpstreamUsage | null = null;
      const text = await adapter.fetch(
        input.url,
        input.headers,
        (v) => {
          usage = v;
        },
        input.format,
      );
      const { upstreamGroups, upstreamRoutes, ...data } = parseSubscription(
        text,
        input.format,
      );
      if (!current()) throw egressError();
      record(null);
      return {
        data: {
          ...data,
          usage,
          groups: upstreamGroups && [...upstreamGroups],
          routes: upstreamRoutes && [...upstreamRoutes],
        },
      };
    } catch (e) {
      if (e instanceof UpstreamHttpError) {
        record("source_http_" + e.upstreamStatus);
        return {
          error: e.code,
          status: e.upstreamStatus,
          retryUntil: e.retryUntil,
        };
      }
      const error =
        e instanceof AppError || e instanceof SubscriptionParseError
          ? e.code
          : "source_fetch_failed";
      record(error);
      return { error };
    } finally {
      this.busy.delete(id);
    }
  }
  exchange(
    id: string,
    socket: Socket,
    url: URL,
    headers: Headers,
    signal?: AbortSignal | null,
  ) {
    return new Promise<Response>((resolve, reject) => {
      const tls = new TunnelHTTPS(module, url, headers);
      const seq = crypto.getRandomValues(new Uint32Array(1))[0];
      let timer: ReturnType<typeof setTimeout>;
      const finish = (error?: unknown, response?: Response) => {
        if (this.active.get(id)?.receive !== receive) return;
        clearTimeout(timer);
        signal?.removeEventListener("abort", timeout);
        this.active.delete(id);
        try {
          socket.send(JSON.stringify({ close: seq }));
        } catch {}
        if (response) resolve(response);
        else reject(error);
      };
      const timeout = () => finish(egressError("source_fetch_timeout"));
      const send = (bytes: Uint8Array) => {
        const frame = new Uint8Array(bytes.length + 4);
        new DataView(frame.buffer).setUint32(0, seq);
        frame.set(bytes, 4);
        socket.send(frame);
      };
      const receive = (message: string | ArrayBuffer) => {
        if (typeof message === "string") {
          if (message === String(seq)) finish(unavailable());
          if (message === "blocked:" + seq)
            finish(egressError("source_url_blocked"));
          return;
        }
        if (
          message.byteLength <= 4 ||
          new DataView(message).getUint32(0) !== seq
        )
          return;
        try {
          clearTimeout(timer);
          timer = setTimeout(timeout, 4200);
          const response = tls.feed(new Uint8Array(message, 4), send);
          if (response) finish(null, response);
        } catch (e) {
          finish(e instanceof AppError ? e : egressError("source_egress_tls"));
        }
      };
      this.active.set(id, {
        socket,
        receive,
        abort: () => finish(unavailable()),
      });
      signal?.addEventListener("abort", timeout, { once: true });
      timer = setTimeout(timeout, 4200);
      try {
        socket.send(JSON.stringify({ open: seq, host: url.hostname }));
        tls.feed(new Uint8Array(), send);
      } catch {
        finish(unavailable());
      }
    });
  }
  stream(ws: Socket) {
    const stream = this.active.get(this.state.getTags(ws)[0]);
    return stream?.socket === ws ? stream : undefined;
  }
  webSocketMessage(ws: Socket, message: string | ArrayBuffer) {
    this.stream(ws)?.receive(message);
  }
  closed(ws: Socket) {
    this.stream(ws)?.abort();
    if (ws.deserializeAttachment() === false) return;
    ws.serializeAttachment(false);
    this.history.record(this.state.getTags(ws)[0], "disconnected");
  }
  webSocketClose(ws: Socket) {
    this.closed(ws);
  }
  webSocketError(ws: Socket) {
    this.closed(ws);
  }
}

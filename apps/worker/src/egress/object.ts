import type {
  DurableObjectState,
  WebSocket as Socket,
  WebSocketPair as Pair,
} from "@cloudflare/workers-types";
import { egressCommandSchema, type UpstreamUsage } from "@palsproxy/contracts";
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
};
type Stream = {
  socket: Socket;
  receive: (message: string | ArrayBuffer) => void;
  abort: () => void;
};
const now = () => Math.floor(Date.now() / 1000);
const unavailable = () => egressError("source_connection_interrupted");

// One SQLite DO per site. Only server metadata and token digests survive hibernation.
export class RefreshEgress {
  readonly state: DurableObjectState;
  readonly env: Bindings;
  readonly peers: Peer[];
  readonly active = new Map<string, Stream>();
  readonly busy = new Set<string>();
  constructor(state: DurableObjectState, env: Bindings) {
    this.state = state;
    this.env = env;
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
    for (const socket of this.state.getWebSockets(id))
      socket.close(1000, "Disconnected");
  }
  async manage(raw: unknown) {
    const input = egressCommandSchema.parse(raw);
    const id = input.action === "add" ? crypto.randomUUID() : input.id;
    const code = input.action === "add" || input.action === "rotate"
      ? pairingCode("egress", id)
      : undefined;
    const hash = code && await digest(code);
    const invalid = () => Response.json({ error: "egress_invalid_server" });
    let peer: Peer | undefined;
    if (input.action === "add") {
      if (
        this.peers.length >= 16 ||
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
      peer.pair = hash;
      peer.expires = now() + 600;
      pairing = { id: peer.id, code, expires_at: peer.expires };
    }
    this.save();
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
      peer.token = hash;
      delete peer.pair;
      delete peer.expires;
      this.save();
    }
    this.disconnect(id);
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server, [id]);
    return new Response(null, {
      status: 101,
      webSocket: client,
    } as ResponseInit);
  }
  async fetch(request: Request) {
    const path = new URL(request.url).pathname;
    if (path === "/connect") return this.connect(request);
    const body = (await request.json()) as Attempt & { previous?: string };
    if (path === "/manage") return this.manage(body);
    if (path === "/list")
      return Response.json({
        items: this.peers.map(
          ({ id, name, enabled, token, last_success_at }) => ({
            id,
            name,
            enabled,
            online: enabled && !!this.socket(id),
            paired: !!token,
            last_success_at,
          }),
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
  async run(input: Attempt): Promise<Outcome> {
    const { id, generation } = input;
    const peer = this.peers.find(
      (p) => p.id === id && p.enabled && p.generation === generation,
    );
    const socket = this.socket(id);
    if (!peer || !socket || this.busy.has(id))
      return { error: "source_egress_offline" };
    this.busy.add(id);
    const current = () =>
      peer.enabled &&
      peer.generation === generation &&
      this.peers.includes(peer);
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
      peer.last_success_at = now();
      this.save();
      return {
        data: {
          ...data,
          usage,
          groups: upstreamGroups && [...upstreamGroups],
          routes: upstreamRoutes && [...upstreamRoutes],
        },
      };
    } catch (e) {
      if (e instanceof UpstreamHttpError)
        return {
          error: e.code,
          status: e.upstreamStatus,
          retryUntil: e.retryUntil,
        };
      return {
        error:
          e instanceof AppError || e instanceof SubscriptionParseError
            ? e.code
            : "source_fetch_failed",
      };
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
  webSocketClose(ws: Socket) {
    this.stream(ws)?.abort();
  }
  webSocketError(ws: Socket) {
    this.stream(ws)?.abort();
  }
}

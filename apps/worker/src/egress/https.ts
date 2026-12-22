import { egressError } from "./client.ts";

type Engine = {
  memory: WebAssembly.Memory;
  buffer(): number;
  start(hostLength: number, end: number): void;
  step(n: number): number;
  output(plain: number): number;
  length(plain: number): number;
  headers(n: number): number;
};
const encoder = new TextEncoder();
const decoder = new TextDecoder("latin1");
const bad = () => egressError("source_invalid_content");
const oversized = () => egressError("source_response_too_large");
const limit = 1048576;

// No filesystem, environment or stderr. Only the platform clock and CSPRNG.
function engine(module: WebAssembly.Module) {
  let wasm: Engine;
  const view = () => new DataView(wasm.memory.buffer);
  const instance = new WebAssembly.Instance(module, {
    wasi_snapshot_preview1: {
      random_get(p: number, n: number) {
        crypto.getRandomValues(new Uint8Array(wasm.memory.buffer, p, n));
        return 0;
      },
      clock_time_get(_: number, _precision: bigint, p: number) {
        view().setBigUint64(p, BigInt(Date.now()) * 1000000n, true);
        return 0;
      },
      environ_sizes_get(a: number, b: number) {
        view().setUint32(a, 0, true);
        view().setUint32(b, 0, true);
        return 0;
      },
      environ_get: () => 0,
      fd_write: () => 8,
      proc_exit: () => {
        throw bad();
      },
    },
  });
  wasm = instance.exports as unknown as Engine;
  return wasm;
}

export function unchunk(bytes: Uint8Array) {
  const result = new Uint8Array(bytes.length);
  let i = 0,
    offset = 0;
  while (i < bytes.length) {
    const lf = bytes.indexOf(10, i);
    if (lf < 0 || lf - i > 1024 || bytes[lf - 1] !== 13) throw bad();
    const size = decoder.decode(bytes.subarray(i, lf - 1)).split(";")[0];
    if (!/^[0-9a-f]{1,12}$/i.test(size)) throw bad();
    const n = parseInt(size, 16);
    i = lf + 1;
    if (n === 0) {
      // Discard bounded trailers. Never let them override response metadata.
      if (bytes.length - i > 8192) throw bad();
      const trailers = decoder.decode(bytes.subarray(i));
      if (!/^(?:[!#$%&'*+.^_\x60|~A-Za-z0-9-]+:[^\r\n]*\r\n)*\r\n$/.test(trailers))
        throw bad();
      return result.subarray(0, offset);
    }
    if (
      i + n + 2 > bytes.length ||
      bytes[i + n] !== 13 ||
      bytes[i + n + 1] !== 10
    )
      throw bad();
    result.set(bytes.subarray(i, i + n), offset);
    offset += n;
    i += n + 2;
  }
  throw bad();
}

// Parse only plaintext authenticated by rustls. A raw TCP EOF never proves
// completion unless HTTP framing independently establishes the full length.
export class TunnelHTTPS {
  private tls: Engine;
  private ptr: number;
  private received = new Uint8Array(limit + 32768);
  private size = 0;
  private head = 0;
  private metadata?: ResponseInit;
  private length?: number;
  private chunked = false;
  private gzip = false;
  constructor(module: WebAssembly.Module, url: URL, headers: Headers) {
    if (url.protocol !== "https:" || url.port)
      throw egressError("source_url_blocked");
    const tls = (this.tls = engine(module));
    const host = encoder.encode(url.hostname);
    const lines = [
      "GET " + url.pathname + url.search + " HTTP/1.1",
      "Host: " + url.hostname,
      "Connection: close",
      "Accept-Encoding: gzip",
    ];
    for (const key of ["User-Agent", "Accept", "Authorization"]) {
      const v = headers.get(key);
      if (v) lines.push(key + ": " + v);
    }
    const request = encoder.encode(lines.join("\r\n") + "\r\n\r\n");
    if (request.length + host.length > 65536) throw bad();
    this.ptr = tls.buffer();
    const a = new Uint8Array(tls.memory.buffer, this.ptr, 65536);
    a.set(host);
    a.set(request, host.length);
    tls.start(host.length, host.length + request.length);
  }
  feed(data: Uint8Array, send: (b: Uint8Array) => void) {
    const tls = this.tls;
    if (data.length > 65536) throw bad();
    new Uint8Array(tls.memory.buffer, this.ptr, data.length).set(data);
    const closed = tls.step(data.length);
    if (closed < 0) throw egressError("source_egress_tls");
    if (tls.length(0))
      send(new Uint8Array(tls.memory.buffer, tls.output(0), tls.length(0)));
    const n = tls.length(1);
    if (this.size + n > this.received.length) throw oversized();
    this.received.set(
      new Uint8Array(tls.memory.buffer, tls.output(1), n),
      this.size,
    );
    this.size += n;
    if (!this.metadata && this.size) {
      const len = Math.min(32768, this.size);
      new Uint8Array(tls.memory.buffer, this.ptr, len).set(
        this.received.subarray(0, len),
      );
      this.head = tls.headers(len);
      if (this.head < 0 || (!this.head && len === 32768)) throw bad();
      if (this.head) {
        const [line, ...rows] = decoder
          .decode(this.received.subarray(0, this.head))
          .split("\r\n");
        const status = Number(line.split(" ")[1]);
        if (status < 200 || status > 599) throw bad();
        const headers = new Headers();
        for (const row of rows) {
          if (!row) continue;
          const idx = row.indexOf(":");
          headers.append(row.slice(0, idx), row.slice(idx + 1).trim());
        }
        this.metadata = { status, headers };
        if (status !== 200) return new Response(null, this.metadata);
        const te = headers.get("transfer-encoding")?.toLowerCase();
        const cl = headers.get("content-length");
        if (te && (te !== "chunked" || cl !== null)) throw bad();
        this.chunked = te === "chunked";
        if (cl !== null) {
          if (!/^\d+$/.test(cl)) throw bad();
          this.length = Number(cl);
          if (this.length > limit) throw oversized();
        }
        const encoding = headers.get("content-encoding")?.toLowerCase();
        if (encoding && !["identity", "gzip"].includes(encoding)) throw bad();
        this.gzip = encoding === "gzip";
      }
    }
    if (!this.metadata) {
      if (closed) throw bad();
      return;
    }
    const b = this.received.subarray(this.head, this.size);
    if (b.length > limit) throw oversized();
    if (this.chunked) {
      if (
        !closed &&
        !(b.length >= 5 && decoder.decode(b.subarray(-4)) === "\r\n\r\n")
      )
        return;
      // Wait for more bytes if a partial data chunk happens to end in the terminator.
      try {
        return this.response(unchunk(b));
      } catch (e) {
        if (closed) throw e;
        return;
      }
    }
    if (!closed && (this.length === undefined || b.length < this.length))
      return;
    if (this.length !== undefined && this.length !== b.length) throw bad();
    return this.response(b);
  }
  private response(b: Uint8Array) {
    const data = new Response(b.slice(), this.metadata);
    return this.gzip
      ? new Response(
          data.body!.pipeThrough(new DecompressionStream("gzip")),
          this.metadata,
        )
      : data;
  }
}

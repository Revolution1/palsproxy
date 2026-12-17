import { createServer } from "node:http";
import type { TestContext } from "node:test";

// Loopback-only fault injection around the real Worker. Never logs credentials.
export async function controlFaultGateway(t: TestContext, upstream: string) {
  const target = new URL(upstream);
  if (target.protocol !== "http:" || target.hostname !== "127.0.0.1")
    throw new Error("Fault gateway requires the isolated loopback Worker");
  const faults = {
    offline: false,
    loseNextUsageAck: false,
    lostBatch: null as null | { id: string; body: string },
    replayed: false,
    replayBodyMatches: false,
    configurationFailures: 0,
    exchangeRequests:0,
    configurationRequests:0,
    telemetryRequests:0,
    diagnosticRequests:0,
  };
  const server = createServer(async (request, response) => {
    try {
      const path = request.url ?? "/";
      if(path.endsWith('/exchange'))faults.exchangeRequests++;
      if(path.endsWith('/diagnostics'))faults.diagnosticRequests++;
      if(path.endsWith('/configuration')||path.endsWith('/control-snapshot'))faults.configurationRequests++;
      if(path.endsWith('/telemetry'))faults.telemetryRequests++;
      if (faults.offline) {
        if (path.endsWith("/configuration")||path.endsWith("/control-snapshot")||path.endsWith("/exchange")) faults.configurationFailures++;
        response.writeHead(503).end();
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const body = Buffer.concat(chunks);
      const headers = new Headers();
      for (const name of ["authorization", "content-type","palsproxy-log-query"])
        if (typeof request.headers[name] === "string")
          headers.set(name, request.headers[name]);
      const result = await fetch(new URL(path, target), {
        method: request.method,
        headers,
        ...(body.length ? { body } : {}),
        redirect: "error",
      });
      const data = await result.text();
      if (path.endsWith("/usage") && result.status === 200) {
        const ack = JSON.parse(data);
        if (faults.loseNextUsageAck) {
          faults.loseNextUsageAck = false;
          faults.lostBatch = { id: ack.batch_id, body: body.toString() };
          faults.offline = true;
          // Commit has happened, but only the start of a 200 ACK reaches the client.
          response.writeHead(200,{"content-length":data.length}).end(data.slice(0,5));
          return;
        }
        if (faults.lostBatch && ack.batch_id === faults.lostBatch.id) {
          faults.replayed = ack.replayed === true;
          faults.replayBodyMatches = body.toString() === faults.lostBatch.body;
        }
      }
      const hint=result.headers.get("palsproxy-log-query");
      response.writeHead(result.status, { "content-type": "application/json",...(hint?{"palsproxy-log-query":hint}:{}) }).end(data);
    } catch {
      if (!response.destroyed) response.writeHead(502).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  }));
  return { faults, origin: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
}

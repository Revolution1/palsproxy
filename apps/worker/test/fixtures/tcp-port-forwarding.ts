import type { TestContext } from "node:test";
import { createServer, connect, type Socket } from "node:net";

/** A second dial address reaching the same XHTTP session table. */
export async function tcpPortForwarding(t: TestContext, targetPort: number) {
  const sockets = new Set<Socket>();
  let connections = 0;
  const server = createServer((downstream) => {
    connections++;
    const upstream = connect(targetPort, "127.0.0.1");
    for (const socket of [downstream, upstream]) {
      sockets.add(socket);
      socket.once("close", () => sockets.delete(socket));
      socket.on("error", () => {
        downstream.destroy();
        upstream.destroy();
      });
    }
    downstream.pipe(upstream).pipe(downstream);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return {
    port: (server.address() as { port: number }).port,
    observed: () => connections,
  };
}

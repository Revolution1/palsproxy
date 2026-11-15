import { createSocket, type Socket } from "node:dgram";
import type { TestContext } from "node:test";

/** Test-only UDP forwarding. Production deployments own their firewall/LB rules. */
export async function udpPortForwarding(
  t: TestContext,
  backendPort: number,
  count = 16,
) {
  const sockets = new Set<Socket>(),
    packets = new Map<number, number>(),
    failures: Error[] = [];
  let closed = false;
  t.after(async () => {
    closed = true;
    await Promise.all(
      [...sockets].map(
        (socket) =>
          new Promise<void>((resolve, reject) => {
            try {
              socket.close(() => resolve());
            } catch (error) {
              if (
                (error as NodeJS.ErrnoException).code ===
                "ERR_SOCKET_DGRAM_NOT_RUNNING"
              )
                resolve();
              else reject(error);
            }
          }),
      ),
    );
  });
  const ports: number[] = [];
  while (ports.length < count) {
    const front = createSocket("udp4");
    front.on("error", (error) => {
      if (!closed) failures.push(error);
    });
    await new Promise<void>((resolve) => front.bind(0, "127.0.0.1", resolve));
    const port = front.address().port;
    if (port === backendPort) {
      front.close();
      continue;
    }
    sockets.add(front);
    ports.push(port);
    const peers = new Map<string, Socket>();
    front.on("message", (data, peer) => {
      if (closed) return;
      packets.set(port, (packets.get(port) ?? 0) + 1);
      const key = peer.address + ":" + peer.port;
      let upstream = peers.get(key);
      if (!upstream) {
        upstream = createSocket("udp4");
        sockets.add(upstream);
        peers.set(key, upstream);
        upstream.on("error", (error) => {
          if (!closed) failures.push(error);
        });
        upstream.on("message", (response, origin) => {
          if (
            !closed &&
            origin.address === "127.0.0.1" &&
            origin.port === backendPort
          )
            front.send(response, peer.port, peer.address);
        });
      }
      upstream.send(data, backendPort, "127.0.0.1");
    });
  }
  return {
    ports: ports.join(","),
    reset: () => packets.clear(),
    observed: () => packets.size,
    failures,
  };
}

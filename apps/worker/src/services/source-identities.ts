import type { ManualNode } from "@palsproxy/contracts";
import { secretDigest } from "../crypto/secrets.ts";
import { canonicalIP } from "./client-ip.ts";
// Display, TLS negotiation and UDP toggles do not create another account budget.
export async function sourceIdentities(
  secret: string | undefined,
  _owner: string,
  nodes: ManualNode[],
  url?: string,
  authorization?: string,
) {
  const host = (value: string) => canonicalIP(value) ?? value.toLowerCase();
  // Current identity only; retired identities remain in the same budget group.
  const values = nodes.flatMap((n) => {
    if (n.protocol === "naive") return [JSON.stringify(["source-account-naive-v1",host(n.server),n.username,n.password])];
    if (n.protocol === "mieru") return [JSON.stringify(["source-account-mieru-v1",host(n.server),n.username,n.password])];
    const connection = [n.protocol, host(n.server), n.port, n.password];
    if ((n.protocol === "http" || n.protocol === "socks") && n.username)
      connection.push(n.username);
    return [
      JSON.stringify(["source-account-v2", ...connection]),
    ];
  });
  if (url) {
    const u = new URL(url);
    u.hash = "";
    values.push(
      JSON.stringify(["source-url-v2", u.href]),
    );
    if (authorization) {
      const normalized = authorization
        .trim()
        .replace(
          /^([^\s]+)\s+(.+)$/,
          (_s, scheme: string, credential: string) =>
            scheme.toLowerCase() + " " + credential,
        );
      values.push(
        JSON.stringify(["source-http-auth-v1", u.origin, normalized]),
      );
    }
  }
  return [
    ...new Set(await Promise.all(values.map((v) => secretDigest(secret, v)))),
  ].sort();
}

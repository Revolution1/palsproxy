import { appOrigin } from "../auth/config.ts";
import type { Bindings } from "../types.ts";

// Decode only the public UUID for service naming. The full code still has to
// pass the site's single-use pairing check. The shell receives no download URL.
function installerArguments(origin: string) {
  return String.raw`set +x
[ "$#" -eq 1 ] || { echo "expected a pairing code" >&2; exit 1; }
device_id=$(printf '%s' "$1" | cut -c4-27 | tr '_-' '/+' | base64 -d |
  od -An -N16 -tx1 | tr -d ' \n' |
  sed -E 's/^(.{8})(.{4})(.{4})(.{4})(.{12})$/\1-\2-\3-\4-\5/')
set -- '${origin}' "$device_id" "$1"
`;
}

export async function installationScript(
  env: Bindings,
  requestUrl: string,
  kind: "agent" | "egress",
) {
  const origin = appOrigin(env, requestUrl);
  if (!env.ASSETS || !/^https:\/\/[a-zA-Z0-9.-]+(:[0-9]+)?$/.test(origin))
    return new Response(null, { status: 503 });

  const asset = await env.ASSETS.fetch(new Request(`${origin}/downloads/${kind}/install.sh`));
  const script = asset.status === 200 ? await asset.text() : "";
  // Missing assets can return the SPA with HTTP 200. Never pipe it to a shell.
  const shebang = kind === "agent" ? "#!/usr/bin/env bash\n" : "#!/bin/sh\n";
  if (!script.startsWith(shebang) || !script.includes("set +x\n") || /@(AMD64|ARM64)@/.test(script))
    return new Response(null, { status: 404 });

  return new Response(script.replace("set +x\n", () => installerArguments(origin)), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

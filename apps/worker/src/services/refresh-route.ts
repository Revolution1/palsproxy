import {
  call,
  egressError,
  unpack,
  type Attempt,
  type Outcome,
} from "../egress/client.ts";
import { UpstreamHttpError } from "../adapters/source-fetch.ts";
import { AppError } from "./errors.ts";
import type { Bindings } from "../types.ts";

export function shouldFallback(e: unknown) {
  if (e instanceof UpstreamHttpError)
    return !e.retryUntil && [403, 408, 502, 504].includes(e.upstreamStatus);
  return (
    e instanceof AppError &&
    [
      "source_fetch_timeout",
      "source_connection_interrupted",
      "source_access_page",
    ].includes(e.code)
  );
}

// One direct attempt at most. Only a transport failure may consume a second mainland attempt.
export async function refreshRoute<T>(
  env: Bindings,
  input: Omit<Attempt, "id" | "generation">,
  pinned: boolean,
  direct: () => Promise<T>,
  admit: () => Promise<void>,
) {
  let original: unknown;
  if (!pinned) {
    try {
      return { ...(await direct()), route: "direct" as const };
    } catch (e) {
      if (!shouldFallback(e) || !env.REFRESH_EGRESS || new URL(input.url).port)
        throw e;
      original = e;
    }
  }
  let previous: string | undefined;
  for (let i = 0; i < 2; i++) {
    const peer = await call<Pick<Attempt, "id" | "generation"> | null>(
      env,
      "select",
      { previous },
    ).catch((e) => {
      if (e instanceof AppError && e.code === "source_egress_offline") return null;
      throw e;
    });
    // No proxy was available to start the refresh. Keep the learned
    // preference for the next run even if direct access works this time.
    if (pinned && i === 0 && !peer)
      return { ...(await direct()), route: "cn" as const };
    if (!peer || (!pinned && previous === peer.id))
      throw original ?? egressError();
    await admit();
    const result = await call<Outcome>(env, "run", { ...peer, ...input, previous });
    if (
      i === 0 &&
      "error" in result &&
      [
        "source_connection_interrupted",
        "source_fetch_timeout",
        "source_egress_offline",
      ].includes(result.error)
    ) {
      original = egressError(result.error);
      previous = peer.id;
      continue;
    }
    return unpack(result);
  }
  throw egressError();
}

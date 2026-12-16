import {
  sessionListSchema,
  sessionCursorSchema,
  revokeOtherSessionsSchema,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { requireFresh, type Principal } from "./principal.ts";
import { digest } from "./setup.ts";
import { AppError } from "./errors.ts";
import { sessionStore, type SessionStore } from "../repositories/security.ts";

// Hints for the account owner only. No raw UA, version, IP or fingerprint.
export function describeDevice(agent = "") {
  const browser = /Edg(?:e|A|iOS)?\//.test(agent)
    ? "Edge"
    : /OPR\//.test(agent)
      ? "Opera"
      : /Firefox\/|FxiOS\//.test(agent)
        ? "Firefox"
        : /Chrome\/|CriOS\//.test(agent)
          ? "Chrome"
          : /Safari\//.test(agent)
            ? "Safari"
            : "";
  const os = /iPhone|iPad|iPod/.test(agent)
    ? "iOS"
    : /Android/.test(agent)
      ? "Android"
      : /Windows/.test(agent)
        ? "Windows"
        : /Macintosh/.test(agent)
          ? "macOS"
          : /CrOS/.test(agent)
            ? "ChromeOS"
            : /Linux/.test(agent)
              ? "Linux"
              : "";
  return [browser, os].filter(Boolean).join(" · ") || null;
}

export class SessionService {
  private repo: SessionStore;
  private p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.p = p;
    if (p.kind !== "session")
      throw new AppError("forbidden", 403, "此操作需要浏览器会话。");
    this.repo = sessionStore(env);
  }
  async revokeOthers(key?: string) {
    requireFresh(this.p);
    if (!key || !/^[A-Za-z0-9_-]{16,128}$/.test(key))
      throw new AppError(
        "idempotency_key_required",
        400,
        "请提供幂等请求标识。",
      );
    const id = await digest(
      JSON.stringify([this.p.hash, "revoke-other-sessions", key]),
    );
    return revokeOtherSessionsSchema.parse(
      await this.repo.revokeOthers(this.p, id),
    );
  }
  async list(rawCursor?: string) {
    const parsed = sessionCursorSchema.optional().safeParse(rawCursor);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "会话分页标识无效。");
    const parts = parsed.data?.split(".");
    const data = await this.repo.list(
      this.p,
      parts ? { time: Number(parts[0]), id: parts[1] } : undefined,
    );
    const items = data.rows
      .slice(0, 50)
      .map((row) => ({ ...row, current: Boolean(row.current) }));
    const last = items.at(-1);
    return sessionListSchema.parse({
      items,
      total: data.totals.total,
      other_sessions: data.totals.others,
      observed_at: data.observed_at,
      next_cursor:
        data.rows.length > 50 && last ? `${last.created_at}.${last.id}` : null,
    });
  }
}

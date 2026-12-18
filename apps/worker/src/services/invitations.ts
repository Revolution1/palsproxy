import type { InvitationFilters } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { requireFresh } from "./principal.ts";
import { AppError } from "./errors.ts";
import { nowSeconds, randomToken } from "./auth.ts";
import { digest } from "./setup.ts";
import { idempotent, decodeReceipt } from "./idempotency.ts";
import {
  invitationStore,
  invitationPolicy,
} from "../repositories/invitations.ts";
import { invitationResponseSchema } from "@palsproxy/contracts";
export class InvitationService {
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  async personalAccess() {
    const a = await invitationPolicy(this.env, this.p);
    if (!a)
      throw new AppError("storage_unavailable", 503, "访问策略尚未准备。");
    return {
      key_days: a.key_days,
      invitation_days: a.invitation_days,
      can_invite:
        !!a.invitations_enabled &&
        (this.p.role !== "member" || !!a.member_invitations),
    };
  }
  async invitations(cursor: string, filters: InvitationFilters = {}) {
    const rows = await invitationStore(this.env, this.p).invitations(
      this.p,
      cursor,
      filters,
    );
    return {
      items: rows.slice(0, 50),
      next_cursor: rows.length > 50 ? rows[49].id : null,
    };
  }
  async invitation(
    email: string | undefined,
    origin: string,
    requestKey?: string,
  ) {
    const access = await invitationPolicy(this.env, this.p);
    if (
      !access?.invitations_enabled ||
      (this.p.role === "member" && !access.member_invitations)
    )
      throw new AppError("forbidden", 403, "邀请创建已关闭。");
    const repo = invitationStore(this.env, this.p);
    return idempotent(
      this.env,
      repo,
      this.p,
      "POST /invitations",
      requestKey,
      { email: email ?? null, origin },
      async (prepare) => {
        const a = await invitationPolicy(this.env, this.p);
        if (!a?.invitations_enabled)
          throw new AppError("forbidden", 403, "暂不接受邀请加入。");
        const raw = randomToken(),
          id = crypto.randomUUID(),
          now = nowSeconds(),
          result = {
            id,
            url: origin + "/#/join?invite=" + raw,
            expires_at: now + a.invitation_days * 86400,
          };
        await prepare(result, "invitation", id);
        await repo.addInvitation(
          this.p,
          id,
          await digest(raw),
          email ?? null,
          now,
          result.expires_at,
          a.revision,
        );
        return result;
      },
    );
  }
  async revealInvitation(id: string) {
    const a = await invitationPolicy(this.env, this.p);
    if (
      !a?.invitations_enabled ||
      (this.p.role === "member" && !a.member_invitations)
    )
      throw new AppError("forbidden", 403, "邀请恢复已关闭。");
    if (this.p.kind === "session") requireFresh(this.p);
    const row = await invitationStore(this.env, this.p).invitationReceipt(
      this.p,
      id,
    );
    if (!row || !row.available || row.expires_at <= nowSeconds())
      throw new AppError(
        "idempotency_unavailable",
        409,
        "原邀请已失效或超出恢复期限。",
      );
    return invitationResponseSchema.parse(await decodeReceipt(this.env, row));
  }
  revokeInvitation(id: string) {
    return invitationStore(this.env, this.p).revokeInvitation(this.p, id);
  }
}

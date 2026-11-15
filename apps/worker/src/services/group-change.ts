import { groupCatalogStore } from "../repositories/group-catalog.ts";
import {
  groupChangePreviewSchema,
  type groupChangeProposalSchema,
  type z,
} from "@palsproxy/contracts";
import { type GroupChangeState } from "../repositories/group-change.ts";
import type { Bindings } from "../types.ts";
import { requireManager, resource, type Principal } from "./principal.ts";
import { AppError } from "./errors.ts";
import { secretDigest } from "../crypto/secrets.ts";

type Proposal = z.infer<typeof groupChangeProposalSchema>;
export class GroupChangeService {
  readonly repo: ReturnType<typeof groupCatalogStore>;
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
    this.repo = groupCatalogStore(env, p);
  }
  async inspect(id: string, revision: number, request: Proposal) {
    requireManager(this.p);
    resource(this.p, "groups", id);
    if (this.p.kind === "key" && !this.p.scopes?.includes("members:read"))
      throw new AppError("forbidden", 403, "预览名单需要成员读取权限。");
    const { preview_token: _token, ...proposal } = request;
    const snapshot = await this.repo.snapshot(this.p, id);
    const state = JSON.parse(snapshot) as GroupChangeState;
    if (state.group.revision !== revision)
      throw new AppError("revision_conflict", 409, "分组已改变。");
    const deleting = "action" in proposal;
    if (
      !deleting &&
      proposal.member_ids &&
      (state.group.status !== "active" ||
        proposal.status !== "active" ||
        proposal.member_ids.some(
          (id) =>
            !state.members.some((m) => m.id === id && m.status === "active"),
        ))
    )
      throw new AppError("revision_conflict", 409, "分组或成员已改变。");
    const beforeGroup = state.groups.find((g) => g.id === id)!;
    const afterGroup = {
      ...beforeGroup,
      status: deleting ? "deleted" : proposal.status,
      members: deleting ? [] : (proposal.member_ids ?? beforeGroup.members),
    };
    const added = state.members.filter(
      (m) =>
        m.status === "active" &&
        !beforeGroup.members.includes(m.id) &&
        afterGroup.members.includes(m.id),
    );
    const removed = state.members.filter(
      (m) =>
        m.status === "active" &&
        beforeGroup.members.includes(m.id) &&
        !afterGroup.members.includes(m.id),
    );
    const affected = new Set([...beforeGroup.members, ...afterGroup.members]);
    const sources = state.sources.map((source) => {
      const access = (memberId: string, after: boolean) =>
        source.owner_id === memberId ||
        (source.status === "active" &&
          !source.excluded.includes(memberId) &&
          source.grants.some((grant) => {
            const group =
              after && grant.group_id === id
                ? afterGroup
                : state.groups.find((g) => g.id === grant.group_id);
            return (
              grant.member_id === memberId &&
              group?.status === "active" &&
              group.members.includes(memberId)
            );
          }));
      let gained_count = 0,
        lost_count = 0,
        retained_count = 0,
        pending_count = 0;
      for (const member of state.members.filter(
        (m) =>
          m.status === "active" &&
          affected.has(m.id) &&
          m.id !== source.owner_id,
      )) {
        const before = access(member.id, false),
          after = access(member.id, true);
        if (!before && after) gained_count++;
        if (before && !after) lost_count++;
        if (before && after) retained_count++;
        if (
          !after &&
          afterGroup.status === "active" &&
          afterGroup.members.includes(member.id) &&
          source.status === "active" &&
          !source.excluded.includes(member.id) &&
          !source.grants.some(
            (g) => g.group_id === id && g.member_id === member.id,
          )
        )
          pending_count++;
      }
      return {
        id: source.id,
        name: source.name,
        gained_count,
        lost_count,
        retained_count,
        pending_count,
      };
    });
    const preview = groupChangePreviewSchema.parse({
      id,
      revision,
      added: added.map(({ id, display_name }) => ({ id, display_name })),
      removed: removed.map(({ id, display_name }) => ({ id, display_name })),
      sources_scope:
        this.p.kind === "key" && !this.p.scopes?.includes("sources:read")
          ? "unavailable"
          : "visible",
      sources: sources.slice(0, 50),
      total_sources: sources.length,
      next_cursor: sources.length > 50 ? sources[49].id : null,
      preview_token: await secretDigest(
        this.env.DATA_ENCRYPTION_KEY,
        JSON.stringify([
          "group-change",
          this.p.id,
          id,
          revision,
          proposal,
          snapshot,
        ]),
      ),
    });
    return { preview, snapshot, effects: sources };
  }
  async preview(id: string, revision: number, proposal: Proposal, cursor = "") {
    if (cursor && !proposal.preview_token)
      throw new AppError("invalid_input", 400, "翻页需要首份预览的确认标识。");
    const state = await this.inspect(id, revision, proposal);
    if (!cursor) return state.preview;
    if (proposal.preview_token !== state.preview.preview_token)
      throw new AppError(
        "revision_conflict",
        409,
        "分享或分组已改变，请从第一页重新预览。",
      );
    if (!state.effects.some((source) => source.id === cursor))
      throw new AppError("invalid_input", 400, "预览游标无效。");
    const remaining = state.effects.filter((source) => source.id > cursor);
    return groupChangePreviewSchema.parse({
      ...state.preview,
      sources: remaining.slice(0, 50),
      next_cursor: remaining.length > 50 ? remaining[49].id : null,
    });
  }
  async guard(id: string, revision: number, proposal: Proposal) {
    const state = await this.inspect(id, revision, proposal);
    if (state.preview.preview_token !== proposal.preview_token)
      throw new AppError(
        "revision_conflict",
        409,
        "分享或分组已改变，请重新预览。",
      );
    return state.snapshot;
  }
}

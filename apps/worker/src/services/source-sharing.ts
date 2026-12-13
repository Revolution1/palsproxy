import {
  sourceSharingPreviewSchema,
  type SourceSharingProposal,
} from "@palsproxy/contracts";
import { type SharingState } from "../repositories/source-sharing.ts";
import {
  sourceSharingStore,
  type SourceSharingStore,
} from "../repositories/source-sharing-store.ts";
import type { Principal } from "./principal.ts";
import type { Bindings } from "../types.ts";
import { secretDigest } from "../crypto/secrets.ts";
import { AppError } from "./errors.ts";

export class SourceSharingService {
  readonly repo: SourceSharingStore;
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
    this.repo = sourceSharingStore(env, p);
  }
  async inspect(id: string, request: SourceSharingProposal) {

    const snapshot = await this.repo.inspect(this.p, id, request);
    const current = JSON.parse(
      snapshot.sharing,
    ) as SourceSharingProposal["sharing"];
    const state = JSON.parse(snapshot.audience_state) as SharingState;
    const proposal = request;
    const { sharing } = proposal;
    if (sharing.groups.some(({ id }) => !state.groups.some((g) => g.id === id && g.status === "active")))
      throw new AppError("revision_conflict", 409, "分组已改变，请重新选择。");
    let group = null,
      accountRevision = null,
      accountGroups = null,
      policyStatus = null;
    if (proposal.distribution) {
      if (snapshot.kind === "managed")
        throw new AppError(
          "source_kind_mismatch",
          400,
          "自建节点不使用上游 IP 限制。",
        );

      group = await this.repo.group(id);
      if (
        !group ||
        group.owner_id !== this.p.id ||
        group.revision !== proposal.distribution.revision
      )
        throw new AppError("revision_conflict", 409, "IP 策略已改变。");
      const graph = await this.repo.accountGraph([group.id]);
      accountRevision = graph.revision;
      accountGroups = graph.accounts.get(group.id)!;
      policyStatus = await this.repo.status(
        group,
        proposal.distribution.policy,
      );
      // Recheck the owner and current account-policy revision after the reads.
      await this.repo.assertPolicyPreview(this.p, id, group);
    }
    const audience = (value: SourceSharingProposal["sharing"]) =>
      state.members
        .filter((m) => {
          if (
            m.status !== "active" ||
            m.id === this.p.id ||
            value.excluded_member_ids.includes(m.id)
          )
            return false;
          if (value.visibility === "circle") return true;
          return (
            value.visibility === "groups" &&
            value.groups.some((approval) => {
              const group = state.groups.find((g) => g.id === approval.id);
              return (
                group?.status === "active" && group.members.includes(m.id)
              );
            })
          );
        })
        .map(({ id, display_name }) => ({ id, display_name }));
    const before = audience(current),
      after = audience(sharing);
    const added = after.filter((m) => !before.some((b) => b.id === m.id));
    const removed = before.filter((m) => !after.some((a) => a.id === m.id));
    const previewToken = await secretDigest(
      this.env.DATA_ENCRYPTION_KEY,
      JSON.stringify([
        "source-sharing",
        this.p.id,
        id,
        snapshot,
        proposal,
        group,
        accountRevision,
        accountGroups,
      ]),
    );
    const preview = sourceSharingPreviewSchema.parse({
      source_id: id,
      revision: snapshot.revision,
      proposal,
      before_count: before.length,
      after_count: after.length,
      added_count: added.length,
      removed_count: removed.length,
      added: added.slice(0, 50),
      removed: removed.slice(0, 50),
      distribution_available:
        snapshot.status === "active" && !snapshot.distribution_paused,
      policy_status: policyStatus,
      preview_token: previewToken,
    });
    return { snapshot, group, accountRevision, accountGroups, preview };
  }
  async preview(id: string, input: SourceSharingProposal) {
    return (await this.inspect(id, input)).preview;
  }
  async save(
    id: string,
    revision: number,
    input: SourceSharingProposal & { preview_token?: string },
  ) {
    const { preview_token, ...proposal } = input;
    const state = await this.inspect(id, proposal);
    if (
      state.snapshot.revision !== revision ||
      (preview_token !== undefined && state.preview.preview_token !== preview_token)
    )
      throw new AppError(
        "source_sharing_changed",
        409,
        "来源、受众或策略已改变，请重新预览。",
      );
    await this.repo.save(
      this.p,
      preview_token || proposal.distribution ? state.snapshot : { id, revision },
      state.preview.proposal,
      state.group,
      state.accountGroups ?? [],
      state.accountRevision,
    );
  }
}

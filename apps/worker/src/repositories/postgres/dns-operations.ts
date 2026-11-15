import {
  nodeDNSPreviewSchema,
  nodeDNSPreviewInputSchema,
  z,
} from "@palsproxy/contracts";
import {
  operationSchema,
  type DNSOperationsRepository,
} from "../dns-operations.ts";
import type { DNSMutationOperationsRepository } from "../dns-mutation-operations.ts";
import { dnsMutationPreviewInputSchema } from "../../domain/dns-mutation-preview.ts";
import {
  parseDNSMutation,
  reconcileDNSMutation,
} from "../../domain/dns-mutation-recovery.ts";
import { reconcileDNSCreation } from "../../domain/dns-creation-recovery.ts";
import { dnsChangeInputSchema } from "../../domain/dns-change-plan.ts";
import { PgDNSPreviews } from "./dns-previews.ts";
import { AppError } from "../../services/errors.ts";
const facts = z.object({
  preview: z.string(),
  intent: z.string(),
  authority_fingerprint: z.string().nullable(),
  records_fingerprint: z.string().nullable(),
  expires_at: z.number(),
});
export class PgDNSOperations extends PgDNSPreviews {
  operation: DNSOperationsRepository["operation"] = (p, id, write = true) => {
    z.uuid().parse(id);
    return this.call("manual_dns_operation", p, { id, write }, operationSchema);
  };
  latest: DNSOperationsRepository["latest"] = (p, machine, node) =>
    this.call(
      "manual_dns_latest",
      p,
      { machine, node },
      operationSchema.nullable(),
    );
  prepare: DNSOperationsRepository["prepare"] = async (
    p,
    machine,
    node,
    previewId,
    operationId = crypto.randomUUID(),
  ) => {
    z.uuid().parse(previewId);
    z.uuid().parse(operationId);
    const raw = await this.call(
      "manual_dns_prepare_facts",
      p,
      { machine, node, preview_id: previewId, mutation: false },
      facts,
    );
    const preview = nodeDNSPreviewSchema.parse(JSON.parse(raw.preview)),
      intent = nodeDNSPreviewInputSchema.parse(JSON.parse(raw.intent));
    if (
      preview.state !== "changes" ||
      !preview.changes.length ||
      !raw.authority_fingerprint ||
      !raw.records_fingerprint
    )
      throw new AppError("revision_conflict", 409, "预览不能执行。");
    return this.call(
      "manual_dns_prepare",
      p,
      {
        machine,
        node,
        id: operationId,
        preview_id: previewId,
        input: intent,
        preview: JSON.parse(raw.preview),
        stored_intent: JSON.parse(raw.intent),
        kind: "create",
        name: preview.host,
      },
      operationSchema,
    );
  };
  prepareMutation: DNSMutationOperationsRepository["prepareMutation"] = async (
    p,
    machine,
    node,
    previewId,
    operationId = crypto.randomUUID(),
    expectedAction,
  ) => {
    z.uuid().parse(previewId);
    z.uuid().parse(operationId);
    const raw = await this.call(
      "manual_dns_prepare_facts",
      p,
      { machine, node, preview_id: previewId, mutation: true },
      facts,
    );
    const preview = JSON.parse(raw.preview),
      stored = JSON.parse(raw.intent),
      input = dnsMutationPreviewInputSchema.parse(stored.input);
    if (
      (expectedAction !== undefined && input.action !== expectedAction) ||
      preview.state !== "changes" ||
      !raw.authority_fingerprint ||
      !raw.records_fingerprint ||
      !stored.mutation
    )
      throw new AppError("revision_conflict", 409, "预览不能执行。");
    const mutation = parseDNSMutation(stored.mutation),
      binding = await this.context(p, machine, node, input);
    const records = z
      .array(dnsChangeInputSchema.shape.current.element)
      .parse(JSON.parse(binding.records));
    if (
      mutation.name !== binding.name ||
      JSON.stringify(mutation.managed) !== JSON.stringify(records)
    )
      throw new AppError("revision_conflict", 409, "绑定快照已改变。");
    return this.call(
      "manual_dns_prepare",
      p,
      {
        machine,
        node,
        id: operationId,
        preview_id: previewId,
        input,
        preview,
        stored_intent: stored,
        kind: input.action,
        name: mutation.name,
        mutation,
      },
      operationSchema,
    );
  };
  claimSubmission: DNSOperationsRepository["claimSubmission"] = (
    p,
    id,
    revision,
    evidence,
  ) =>
    this.call(
      "manual_dns_claim",
      p,
      { id, revision, evidence },
      operationSchema,
    );
  cancelPrepared: DNSOperationsRepository["cancelPrepared"] = async (
    p,
    id,
    revision,
  ) => {
    await this.call("manual_dns_cancel", p, { id, revision }, z.null());
  };
  observe: DNSOperationsRepository["observe"] = async (
    p,
    id,
    revision,
    state,
    recovery,
  ) => {
    if (state !== "unconfirmed" && state !== "conflict")
      throw new AppError("invalid_input", 400, "恢复状态无效。");
    await this.call(
      "manual_dns_observe",
      p,
      { id, revision, state, recovery },
      z.null(),
    );
  };
  completeConfirmed: DNSOperationsRepository["completeConfirmed"] = async (
    p,
    id,
    revision,
    rawRecords,
    recovery,
  ) => {
    const op = await this.operation(p, id);
    if (op.kind !== "create")
      throw new AppError(
        "revision_conflict",
        409,
        "绑定变更必须使用专用确认流程。",
      );
    const preview = nodeDNSPreviewSchema.parse(JSON.parse(op.preview)),
      records = z
        .array(dnsChangeInputSchema.shape.current.element)
        .min(1)
        .max(32)
        .parse(rawRecords);
    const match = reconcileDNSCreation(
      preview.changes.map((c) => c.after),
      records,
      new Set(records.map((r) => r.id)),
    );
    if (match.state !== "confirmed")
      throw new AppError("revision_conflict", 409, "记录与原始意图不一致。");
    await this.call(
      "manual_dns_complete",
      p,
      {
        id,
        revision,
        recovery,
        records_text: JSON.stringify(match.records),
        expected_kind: "create",
      },
      operationSchema,
    );
  };
  completeMutation: DNSMutationOperationsRepository["completeMutation"] =
    async (p, id, revision, rawRecords, recovery) => {
      const op = await this.operation(p, id);
      if (op.kind === "create" || !op.mutation)
        throw new AppError("revision_conflict", 409, "不是绑定变更操作。");
      const input = dnsMutationPreviewInputSchema.parse(JSON.parse(op.intent)),
        mutation = parseDNSMutation(JSON.parse(op.mutation)),
        records = z
          .array(dnsChangeInputSchema.shape.current.element)
          .max(32)
          .parse(rawRecords),
        owned = new Set(mutation.managed.map((r) => r.id));
      const result = reconcileDNSMutation(
        mutation,
        records,
        new Set(records.filter((r) => !owned.has(r.id)).map((r) => r.id)),
      );
      if (
        result.state !== "confirmed" ||
        input.action !== op.kind ||
        (op.kind === "delete"
          ? result.records.length !== 0
          : result.records.length === 0)
      )
        throw new AppError(
          "revision_conflict",
          409,
          "核对结果与变更意图不一致。",
        );
      return this.call(
        "manual_dns_complete",
        p,
        {
          id,
          revision,
          recovery,
          records_text: JSON.stringify(result.records),
          expected_kind: op.kind,
        },
        operationSchema,
      );
    };
}

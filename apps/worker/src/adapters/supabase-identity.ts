import { isSupabaseProject } from "./supabase-project.ts";
import { manualDNSActions } from "./manual-dns-actions.ts";
import { z } from "@palsproxy/contracts";
import { AppError, historyRangeTooLarge } from "../services/errors.ts";
export const identityActions = [
 "read_batch",
 "admin_overview", "usage_policy_read", "usage_policy_update",
 ...manualDNSActions,
 "agent_presence_receive",
 "node_state_set","node_health_read",
 "machine_fleet",
 "machine_traffic_read","machine_resource_history","machine_presence_history","machine_history_prune","storage_retention_read","storage_retention_update","storage_retention_run",
 "machine_presence_read", "agent_usage_receive", "traffic_read", "machine_usage_list", "machine_usage_summary",
 "managed_source_snapshot","managed_source_assert","managed_source_follow",
 "certificate_workflow_start","certificate_workflow_status","certificate_workflow_resume","certificate_workflow_due","certificate_workflow_inspect","certificate_workflow_complete","certificate_workflow_advance","certificate_workflow_attention","certificate_workflow_block","certificate_workflow_claim","certificate_workflow_release","certificate_workflow_cancel","certificate_workflow_resume_cleanup","certificate_workflow_due_cleanup","certificate_workflow_claim_cleanup","certificate_workflow_cleanup_facts","certificate_workflow_finish_cleanup","certificate_workflow_stop_cleanup",
 "certificate_renewal_read","certificate_renewal_certificate","certificate_renewal_configure","certificate_renewal_due","certificate_renewal_dispatch",
 "native_order_read","native_order_claim","native_order_record","native_action_read","native_action_claim","native_action_record","native_admission_read","native_admission_retain","native_admission_verify","native_admission_next",
 "certificate_machine_observations",
  "certificate_deployment_facts","certificate_deployment_select", "certificate_challenge_read","certificate_challenge_prepare","certificate_challenge_claim","certificate_challenge_retry","certificate_challenge_acceptance","certificate_challenge_valid","certificate_challenge_failed","certificate_issuance_read","certificate_issuance_prepare","certificate_issuance_claim","certificate_issuance_retry","certificate_issuance_record", "certificate_dns_read","certificate_dns_prepare","certificate_txt_operation","certificate_txt_prepare","certificate_txt_authorize","certificate_txt_claim","certificate_txt_not_required","certificate_txt_proof","certificate_txt_present","certificate_txt_cleaned", "certificate_dns_grant", "certificate_order_read","certificate_order_prepare","certificate_order_claim","certificate_order_original","certificate_order_record", "site_certificate_dispatch", "certificate_task_read","certificate_task_latest","certificate_task_create","certificate_task_cancel","certificate_agent_pending","certificate_agent_intent","certificate_agent_attach","certificate_agent_issued","certificate_agent_received", "site_dns_pending","site_dns_cleanup_candidates","site_dns_authorized","site_dns_attempted","site_dns_activate","site_dns_claim","site_dns_claim_update","site_dns_finish","site_dns_claim_cleanup","site_dns_finish_cleanup", "node_dns_state", "node_dns_observation_save", "node_dns_expectation_save", "node_dns_receipt", "machine_directory", "node_publish", "node_rename", "node_list", "node_receipt", "node_clean_receipts", "node_archive", "node_archive_impact",
 "agent_task_hints",
 "managed_audience", "agent_audience_apply", "agent_audience_assert",
 "agent_configuration_snapshot",
 "subscription_period",
 "subscription_adjust",
 "subscription_access_read",
 "machine_capacity",
 "machine_identity", "machine_heartbeat",
 "machine_receipt", "machine_clean_receipts",
 "machine_create", "machine_issue_enrollment",
 "machine_rename", "machine_calibrate", "machine_record", "machine_revoke", "machine_delete_impact", "machine_delete", "machine_reset_pairing",
  "machine_slots",
  "machine_enrollment_pending",
  "machine_enrollment_recover",
  "machine_enrollment_consume",
  "operations_list",
  "operations_receipt",
  "operations_act",
  "source_governance_list",
  "source_governance_update",
  "subscription_source_updates",
  "subscription_recipe_targets",
  "subscription_apply_recipe",
  "recipe_preview_assert",
  "source_usage_list",
  "source_usage_summaries",
  "source_impact",
  "source_lifecycle",
  "source_delivery",
  "distribution_admit",
  "generation_request",
  "generation_request_receipt",
  "generation_request_clean",
  "generation_read",
  "generation_initialize",
  "generation_claim",
  "generation_discard",
  "generation_current",
  "generation_snapshot",
  "generation_finish",
  "subscription_delivery_resolve",
  "subscription_delivery_template",
  "subscription_links_list",
  "subscription_links_get",
  "subscription_links_verify",
  "subscription_links_create",
  "subscription_links_rename",
  "subscription_links_status",
  "subscription_links_receipt",
  "subscription_links_clean",
  "subscription_history_read",
  "subscription_history_assert",
  "subscription_failures",
  "subscription_failure_record",
  "recipe_deletion",
  "recipe_delete",
  "recipe_delete_version",
  "recipe_delete_receipt",
  "recipe_share_policy",
  "recipe_share_set",
  "recipe_share_read",
  "recipe_shares",
  "recipe_create",
  "recipe_append",
  "recipe_head",
  "recipe_version",
  "recipe_list",
  "recipe_versions",
  "recipe_dependencies",
  "recipe_receipt",
  "recipe_clean_receipts",

  "subscription_list",
  "subscription_read",
  "subscription_owned",
  "subscription_history_latest",
  "subscription_create",
  "subscription_update",
  "subscription_remove",
  "subscription_status",
  "subscription_rotate",
  "subscription_assert_link",
  "subscription_receipt",
  "subscription_clean_receipts",

  "sharing_inspect",
  "sharing_save",
  "sharing_policy_assert",
  "distribution_graph",
  "distribution_group",
  "distribution_status",
  "distribution_assert",
  "distribution_set",
  "distribution_merge",
  "public_members",
  "group_snapshot",
  "group_update",
  "group_delete",
  "group_members",
  "groups_list",
  "group_create",
  "group_receipt",
  "group_clean_receipts",
  "routing_rules_read", "routing_rules_update",
  "notices_list",
  "notice_create",
  "notice_edit",
  "notice_transition",
  "notice_receipt",
  "notice_clean_receipts",
  "audit_egress",
  "audit_admin",
  "activity_personal",
  "key_lookup",
  "key_use",
  "keys_list",
  "key_policy",
  "key_create",
  "key_delete",
  "key_revoke",
  "key_receipt",
  "key_clean_receipts",
  "site_read",
  "site_update",
  "managed_members",
  "managed_member",
  "member_access",
  "member_update",
  "member_profile",
  "requests_admit",
  "usage_admit",
  "source_refresh_actor",
  "source_refresh_dispatch",
  "source_refresh_invalidate",
  "source_history",
  "source_import_settings",
  "source_remote",
  "source_enqueue",
  "source_sync_claim",
  "source_sync_authorize",
  "source_sync_validate",
  "source_sync_fail",
  "source_sync_pending",
  "sources_list",
  "source_snapshot",
  "source_update",
  "source_record",
  "source_metadata",
  "source_create",
  "source_replace",
  "source_owner_name",
  "source_plan",
  "source_receipt",
  "source_clean_receipts",
  "source_assert_node",
  "script_execution_start",
  "script_execution_finish",
  "invitation_policy",
  "invitations_list",
  "invitation_create",
  "invitation_revoke",
  "invitation_receipt",
  "invitation_clean_receipts",
  "sessions_list",
  "sessions_revoke_others",
  "access_read",
  "access_update",
  "instance_read",
  "instance_initialize",
  "policy",
  "invitation_preview",
  "owner",
  "site_upgrade_owner",
  "password",
  "limit",
  "cleanup",
  "session",
  "revoke",
  "issue",
  "bootstrap",
  "set_password",
  "put_oauth",
  "consume_oauth",
  "github_member",
  "bind_github",
] as const;
export type IdentityAction = (typeof identityActions)[number];
// machine_history_v1 allows 8 MiB of batch payloads before the JSON wrapper
// and separators. The other projections return up to 20,000 rows each.
const historyResponseBytes: Partial<Record<IdentityAction, number>> = {
  machine_traffic_read: 8 * 1024 * 1024 + 64 * 1024,
  machine_presence_history: 5 * 1024 * 1024,
  machine_resource_history: 12 * 1024 * 1024,
};
const mapped: Record<string, AppError["status"]> = {
  auth_config_stale: 503,
  authentication_required: 401,
  owner_already_bound: 409,
  database_transition_conflict: 409,
  identity_binding_failed: 409,
  invitation_required: 403,
  database_feature_unavailable: 503,
  invalid_input: 400,
  storage_unavailable: 503,
};
// Only pure reads may split after a confirmed response-size overflow.
export class ReadBatchOverflow extends Error {}
export class SupabaseIdentity {
  readonly endpoint: string;
  private key: string;
  readonly timeoutMs: number;
  readonly retries: number;
  private fetcher: typeof fetch;
  constructor(options: {
    origin: string;
    key: string;
    functionName?: string;
    timeoutMs?: number;
    retries?: number;
    fetcher?: typeof fetch;
  }) {
    let url: URL;
    try {
      url = new URL(options.origin);
    } catch {
      throw new AppError(
        "database_configuration_invalid",
        503,
        "数据库部署配置无效。",
      );
    }
    const name = options.functionName ?? "palsproxy_identity_v1";
    if (
      !isSupabaseProject(url.origin) ||
      url.username ||
      url.password ||
      url.port ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      !/^palsproxy_identity(?:_test_[a-f0-9]{16})?_v1$/.test(name) ||
      !options.key.startsWith("sb_secret_") ||
      !Number.isInteger(options.timeoutMs ?? 10000) ||
      (options.timeoutMs ?? 10000) < 1 ||
      (options.timeoutMs ?? 10000) > 60000 ||
      !Number.isInteger(options.retries ?? 3) ||
      (options.retries ?? 3) < 0 ||
      (options.retries ?? 3) > 5
    )
      throw new AppError(
        "database_configuration_invalid",
        503,
        "数据库部署配置无效。",
      );
    this.endpoint = url.origin + "/rest/v1/rpc/" + name;
    this.key = options.key;
    this.timeoutMs = options.timeoutMs ?? 10000;
    this.retries = options.retries ?? 3;
    this.fetcher = options.fetcher ?? fetch.bind(globalThis);
  }
  async call<T>(
    action: IdentityAction,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
    requestId?: string,
  ): Promise<T> {
    if (!identityActions.includes(action))
      throw new AppError(
        "database_feature_unavailable",
        503,
        "此数据库后端尚未实现该操作。",
      );
    const maxBytes =
      action === "sources_list"
        ? 8388608
        : [
              "subscription_period",
              "subscription_access_read",
              "subscription_source_updates",
              "source_usage_list",
              "generation_current",
              "generation_snapshot",
              "routing_rules_read", "routing_rules_update",
              "notices_list",
              "recipe_create",
              "recipe_append",
              "recipe_version",
              "subscription_delivery_template",
              "subscription_delivery_resolve",
              "recipe_share_read",
              "subscription_list",
              "subscription_read",
              "subscription_create",
              "subscription_update",
              "subscription_history_latest",
              "subscription_history_read",
              "source_create",
              "source_replace",
              "source_snapshot",
            ].includes(action)
          ? 1048576
          : action === "keys_list"
            ? 2097152
            : action === "key_create"
              ? 131072
              : (action === "managed_members" || action === "audit_admin")
                ? 262144
                : 65536;
    // A directory page carries up to 51 serialized heartbeats before the
    // public list projection removes their logs. Keep single reads and writes bounded as before.
    const defaultResponseBytes = action === "read_batch" ? 8388608
      : action === "machine_directory" && !input.id ? 262144 : maxBytes;
    const body = JSON.stringify({
      p_action: action,
      p_input: input,
      p_request_id: requestId ?? null,
    });
    if (new TextEncoder().encode(body).length > (action === "read_batch" ? 1048576 : maxBytes))
      throw new AppError("invalid_input", 400, "请求过大。");
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      let data: unknown;
      let historyOverflow = false;
      let batchOverflow = false;
      let bytes = 0;
      try {
        response = await this.fetcher(this.endpoint, {
          method: "POST",
          headers: { apikey: this.key, "Content-Type": "application/json" },
          body,
          redirect: "manual",
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (response.status >= 300 && response.status < 400) {
          await response.body?.cancel();
          throw Error("redirect rejected");
        }
        const historyLimit = response.ok ? historyResponseBytes[action] : undefined;
        const maxResponseBytes = historyLimit ?? defaultResponseBytes;
        const reader = response.body?.getReader();
        if (!reader) throw Error("empty response");
        const chunks: Uint8Array[] = [];
        try {
          for (;;) {
            const chunk = await reader.read();
            if (chunk.done) break;
            bytes += chunk.value.length;
            if (bytes > maxResponseBytes) {
              historyOverflow = historyLimit !== undefined;
              batchOverflow = response.ok && action === "read_batch";
              await reader.cancel();
              throw Error("response limit");
            }
            chunks.push(chunk.value);
          }
        } finally {
          reader.releaseLock();
        }
        const joined = new Uint8Array(bytes);
        let offset = 0;
        for (const chunk of chunks) {
          joined.set(chunk, offset);
          offset += chunk.length;
        }
        data = JSON.parse(new TextDecoder().decode(joined));
      } catch {
        if (historyOverflow) throw historyRangeTooLarge();
        if (batchOverflow) throw new ReadBatchOverflow();
        throw new AppError(
          "database_operation_failed",
          503,
          "数据库操作结果未确认，请保留原请求标识。",
          true,
        );
      }
      if (!response.ok) {
        const error = z
          .object({ code: z.string(), message: z.string().optional() })
          .safeParse(data);
        if (error.success) {
          if (
            ["40001", "40P01"].includes(error.data.code) &&
            attempt < this.retries
          )
            continue;
          const code = error.data.message;
          if (
            error.data.code === "P0001" &&
            code &&
            Object.hasOwn(mapped, code)
          )
            throw new AppError(
              code,
              mapped[code],
              "数据库操作未完成。",
              code === "database_transition_conflict",
            );
          throw Object.assign(
            new AppError(
              "database_operation_failed",
              503,
              "数据库操作未完成。",
              true,
            ),
            {
              rpcCode: /^(?:[A-Z0-9]{5}|PGRST[0-9]{3})$/.test(error.data.code)
                ? error.data.code
                : undefined,
              sqlstate: /^[A-Z0-9]{5}$/.test(error.data.code)
                ? error.data.code
                : undefined,
            },
          );
        }
        throw new AppError(
          "database_operation_failed",
          503,
          "数据库操作未完成。",
          true,
        );
      }
      // Preserve the single-read limit without serializing typical small responses again.
      if (action === "read_batch" && Array.isArray(data)) {
        const limit = input.action === "sources_list" ? 8388608
          : input.action === "source_snapshot" ? 1048576 : 65536;
        if (bytes > limit && data.some(row => new TextEncoder().encode(JSON.stringify(row)).length > limit))
          throw new AppError("database_operation_failed", 503, "数据库响应过大。");
      }
      const parsed = schema.safeParse(data);
      if (!parsed.success)
        throw new AppError(
          "database_operation_failed",
          503,
          "数据库响应无效。",
          true,
        );
      return parsed.data;
    }
  }
}

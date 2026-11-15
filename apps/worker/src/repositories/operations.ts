import { operationView } from "./operation-view.ts";
import { CircleRepository } from "./circle.ts";
import { requireManager, type Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
import {
  operationsSchema,
  type z,
  operationActionSchema,
} from "@palsproxy/contracts";

export class OperationsRepository extends CircleRepository {
  async list(p: Principal, kind = "", cursor = "", taskId = "", state = "") {
    requireManager(p);
    const now = Math.floor(Date.now() / 1000);
    const { projection, attention } = operationView(now);
    try {
      const result = await this.db.batch([
        ...this.principalGuard(p),
        ...this.credentialScopeGuard(p, "site:manage"),
        this.statement(
          `SELECT * FROM (${projection}) WHERE (?='' OR kind=?) AND kind||':'||id>? AND (?='' OR id=?) AND (?='' OR (?='attention' AND (${attention})) OR state=?) ORDER BY kind,id LIMIT 51`,
          kind,
          kind,
          cursor,
          taskId,
          taskId,
          state,
          state,
          state,
        ),
        this.statement(
          "SELECT count(*) AS n FROM machines WHERE enrollment_state='paired'",
        ),
      ]);
      const rows = result.at(-2)!.results as Record<string, unknown>[];
      return {
        sampled_at: now,
        items: rows.slice(0, 50).map((r) => ({
          ...r,
          can_cancel: !!r.can_cancel,
          can_retry: !!r.can_retry,
        })),
        next_cursor:
          rows.length > 50 ? rows[49].kind + ":" + rows[49].id : null,
        agents: Number((result.at(-1)!.results[0] as { n: number }).n),
      };
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("forbidden", 403, "任务查看权限已改变。");
      throw error;
    }
  }
  async readControlReceipt(p: Principal, id: string) {
    requireManager(p);
    try {
      const result = await this.db.batch([
        ...this.principalGuard(p),
        ...this.credentialScopeGuard(p, "site:manage"),
        this.statement(
          "SELECT request_hash FROM operation_control_receipts WHERE id=? AND created_at>=unixepoch()-604800",
          id,
        ),
      ]);
      return result.at(-1)!.results[0] as { request_hash: string } | undefined;
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("forbidden", 403, "任务控制权限已改变。");
      throw error;
    }
  }
  async act(
    p: Principal,
    kind: string,
    id: string,
    input: z.infer<typeof operationActionSchema>,
    receipt: { id: string; hash: string },
  ) {
    requireManager(p);
    const statements = [
      ...this.credentialScopeGuard(p, "site:manage"),
      this.statement(
        "DELETE FROM operation_control_receipts WHERE created_at<unixepoch()-604800",
      ),
    ];
    if (kind === "sync" && input.action === "cancel") {
      statements.push(
        this.statement(
          "UPDATE source_sync_jobs SET state='cancelled',finished_at=unixepoch(),error_code='operation_cancelled',authorization_sealed=NULL,replacement_sealed=NULL,replacement_headers_sealed=NULL,lease_token=NULL,lease_until=NULL WHERE id=? AND state IN ('queued','running')",
          id,
        ),
        ...this.guard(),
      );
    } else if (
      kind === "generation" &&
      input.action === "retry" &&
      input.revision
    ) {
      statements.push(
        this.statement(
          "UPDATE subscription_generation_state SET status='pending',due_at=0,error_code=NULL,requested_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),requested_revision=? WHERE subscription_id=? AND status='failed' AND lease_until<=unixepoch() AND EXISTS(SELECT 1 FROM subscriptions s JOIN members m ON m.id=s.owner_id WHERE s.id=subscription_id AND s.revision=? AND s.status='active' AND m.status='active')",
          input.revision,
          id,
          input.revision,
        ),
        ...this.guard(),
      );
    } else throw new AppError("invalid_input", 400, "该任务不支持此操作。");
    statements.push(
      this.statement(
        "INSERT INTO operation_control_receipts(id,request_hash,created_at) VALUES(?,?,unixepoch())",
        receipt.id,
        receipt.hash,
      ),
    );
    await this.write(p, "operation." + input.action, id, statements);
  }
}

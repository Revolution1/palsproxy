import type { SubscriptionChecks } from "./subscription-checks.ts";
import { sourceReadGuards } from "./source-read-guards.ts";
import { ManagedSourceRepository } from "./managed-sources.ts";
import { RecipeRepository } from "./recipes.ts";
import { UsageBudgetRepository } from "./usage-budgets.ts";
import type { SubscriptionHistoryRow } from "./subscription-history-row.ts";
import { AppError } from "../services/errors.ts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import type {
  SubscriptionInput,
  SubscriptionListFilters,
} from "@palsproxy/contracts";
import type { DatabaseStatement } from "../database/port.ts";

export type SubscriptionRow = {
  id: string;
  owner_id: string;
  record?: string | null;
  name: string;
  inputs: string;
  target: SubscriptionInput["target"];
  status: "active" | "paused";
  revision: number;
  token_hash: string;
  sealed_token: string;
  template_recipe_id?: string | null;
  template_version?: number | null;
  script_recipe_id?: string | null;
  script_version?: number | null;
  template_params?: string | null;
  script_params?: string | null;
  created_at: string;
  updated_at: string;
  default_link_label?: string;
  default_link_status?: "active" | "paused";
  default_link_last_download_at?: number | null;
  link_count?: number;
  base_node_count?: number | null;
  base_generated_at?: string | null;
};
/** Internal storage. Routes must authorize resource scopes before invoking mutations. */
export class SubscriptionRepository extends CircleRepository {
  validationGuards(
    p: Principal,
    checks?: SubscriptionChecks,
  ): DatabaseStatement[] {
    if (!checks) return [];
    return [
      ...sourceReadGuards(this, p, checks.sources),
      ...checks.managed.flatMap((guard) =>
        new ManagedSourceRepository(this.db).currentGuard(p, guard),
      ),
      ...checks.recipes.flatMap((binding) =>
        new RecipeRepository(this.db).readGuards(
          p,
          binding.recipe_id,
          binding.version,
        ),
      ),
      ...(checks.readSubscription
        ? [
            ...this.keyGuard(
              p,
              "subscriptions:read",
              checks.readSubscription.id,
            ),
            ...this.subscriptionGuard(
              p.id,
              checks.readSubscription.id,
              checks.readSubscription.revision,
            ),
          ]
        : []),
    ];
  }
  async assertLink(p: Principal, id: string, revision: number) {
    try {
      await this.db.batch([
        ...this.principalGuard(p),
        ...this.keyGuard(p, "subscriptions:links", id),
        ...this.subscriptionGuard(p.id, id, revision),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "权限或订阅已改变，请重新读取。",
        );
      throw error;
    }
  }

  keyGuard(
    p: Principal,
    scope: "subscriptions:read" | "subscriptions:write" | "subscriptions:links",
    id: string | null,
    create = false,
  ) {
    if (p.kind !== "key") return [];
    const guard = crypto.randomUUID();
    const access = create
      ? "json_extract(k.resource_policy,'$.subscriptions.allow_create')=1 AND json_type(k.resource_policy,'$.subscriptions.existing_ids')='array' AND json_array_length(k.resource_policy,'$.subscriptions.existing_ids')<100"
      : id === null
        ? "1"
        : "EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.subscriptions.existing_ids') WHERE value=?)";
    return [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok)
         SELECT ?,CASE WHEN EXISTS(
           SELECT 1 FROM api_keys k WHERE k.member_id=? AND k.token_hash=?
           AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value=?)
           AND ${access}
         ) THEN 1 ELSE 0 END`,
        guard,
        p.id,
        p.hash,
        scope,
        ...(create || id === null ? [] : [id]),
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
  async readOwned(p: Principal, cursor: string, id?: string) {
    try {
      const result = await this.db.batch([
        ...this.principalGuard(p),
        ...this.keyGuard(p, "subscriptions:read", id ?? null),
        this.statement(
          `SELECT s.*,(SELECT COUNT(*)+1 FROM subscription_links l WHERE l.subscription_id=s.id) AS link_count FROM subscriptions s WHERE s.owner_id=? AND s.id${id ? "=" : ">"}?
           ${p.kind === "key" ? "AND EXISTS(SELECT 1 FROM api_keys k,json_each(k.resource_policy,'$.subscriptions.existing_ids') granted WHERE k.member_id=s.owner_id AND k.token_hash=? AND granted.value=s.id)" : ""}
           ORDER BY s.id LIMIT 51`,
          p.id,
          id ?? cursor,
          ...(p.kind === "key" ? [p.hash] : []),
        ),
      ]);
      return result.at(-1)!.results as SubscriptionRow[];
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "权限已改变，请重新读取。",
        );
      throw error;
    }
  }
  getOwned(owner: string, id: string) {
    return this.statement(
      "SELECT * FROM subscriptions WHERE owner_id=? AND id=?",
      owner,
      id,
    ).first<SubscriptionRow>();
  }
  async listFiltered(
    p: Principal,
    cursor: string,
    filters: SubscriptionListFilters,
  ) {
    const clauses = ["s.owner_id=?"],
      args: (string | number | null)[] = [p.id];
    if (p.kind === "key") {
      clauses.push(
        "EXISTS(SELECT 1 FROM api_keys k,json_each(k.resource_policy,'$.subscriptions.existing_ids') granted WHERE k.member_id=s.owner_id AND k.token_hash=? AND granted.value=s.id)",
      );
      args.push(p.hash);
    }
    if (filters.q) {
      clauses.push("instr(lower(s.name),lower(?))>0");
      args.push(filters.q);
    }
    if (filters.status) {
      clauses.push("s.status=?");
      args.push(filters.status);
    }
    if (filters.target) {
      clauses.push("s.target=?");
      args.push(filters.target);
    }
    const where = clauses.join(" AND ");
    try {
      const result = await this.db.batch([
        ...this.principalGuard(p),
        ...this.keyGuard(p, "subscriptions:read", null),
        this.statement(
          `SELECT s.*,(SELECT COUNT(*)+1 FROM subscription_links l WHERE l.subscription_id=s.id) AS link_count FROM subscriptions s WHERE ${where} AND s.id>? ORDER BY s.id LIMIT 51`,
          ...args,
          cursor,
        ),
        this.statement(
          `SELECT COUNT(*) AS total FROM subscriptions s WHERE ${where}`,
          ...args,
        ),
      ]);
      return {
        rows: result.at(-2)!.results as SubscriptionRow[],
        total: Number((result.at(-1)!.results[0] as { total: number }).total),
      };
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "权限已改变，请重新读取。",
        );
      throw error;
    }
  }
  async listOwned(owner: string, cursor = "", allowed?: string[]) {
    return (
      await this.statement(
        `SELECT id,name,target,status,revision,created_at,updated_at,record,CASE WHEN template_recipe_id IS NULL THEN NULL ELSE json_object('recipe_id',template_recipe_id,'version',template_version) END AS template_json FROM subscriptions WHERE owner_id=? AND id>? ${allowed ? "AND id IN (SELECT value FROM json_each(?))" : ""} ORDER BY id LIMIT 51`,
        owner,
        cursor,
        ...(allowed ? [JSON.stringify(allowed)] : []),
      ).all()
    ).results;
  }
  subscriptionGuard(owner: string, id: string, revision: number) {
    const guard = crypto.randomUUID();
    return [
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM subscriptions WHERE id=? AND owner_id=? AND revision=?) THEN 1 ELSE 0 END",
        guard,
        id,
        owner,
        revision,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
  async latestHistory(owner: string, id: string) {
    return this.statement(
      "SELECT * FROM subscription_history WHERE subscription_id=? AND owner_id=? ORDER BY revision DESC LIMIT 1",
      id,
      owner,
    ).first<SubscriptionHistoryRow>();
  }
  historyStatements(rows: SubscriptionHistoryRow[]) {
    return rows.map((row) =>
      this.statement(
        "INSERT INTO subscription_history(id,subscription_id,owner_id,actor_id,action,revision,created_at,node_count,spec_ciphertext,restored_from,output_ciphertext,node_changes) SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE ?<>'baseline' OR NOT EXISTS(SELECT 1 FROM subscription_history WHERE subscription_id=?)",
        row.id,
        row.subscription_id,
        row.owner_id,
        row.actor_id,
        row.action,
        row.revision,
        row.created_at,
        row.node_count,
        row.spec_ciphertext,
        row.restored_from,
        row.output_ciphertext ?? null,
        row.node_changes ?? null,
        row.action,
        row.subscription_id,
      ),
    );
  }
  async create(
    p: Principal,
    row: SubscriptionRow,
    checks: SubscriptionChecks | undefined = undefined,
    history: SubscriptionHistoryRow[] = [],
  ) {
    // Ownership comes from the authenticated principal, never a request's owner_id.
    await this.write(p, "subscription.created", row.id, [
      ...this.keyGuard(p, "subscriptions:write", row.id, true),
      ...new UsageBudgetRepository(this.db).resourceGuard(
        p.id,
        "subscriptions",
      ),
      ...this.validationGuards(p, checks),
      this.statement(
        "INSERT INTO subscriptions(id,owner_id,name,inputs,target,status,revision,token_hash,sealed_token,created_at,updated_at,template_recipe_id,template_version,base_node_count,base_generated_at,script_recipe_id,script_version,template_params,script_params) VALUES(?,?,?,?,?,'active',1,?,?,?,?,?,?,?,?,?,?,?,?)",
        row.id,
        p.id,
        row.name,
        row.inputs,
        row.target,
        row.token_hash,
        row.sealed_token,
        row.created_at,
        row.updated_at,
        row.template_recipe_id ?? null,
        row.template_version ?? null,
        row.base_node_count ?? null,
        row.base_generated_at ?? null,
        row.script_recipe_id ?? null,
        row.script_version ?? null,
        row.template_params ?? null,
        row.script_params ?? null,
      ),
      ...this.historyStatements(history),
      ...(p.kind === "key"
        ? [
            this.statement(
              "UPDATE api_keys SET resource_policy=json_insert(json_set(resource_policy,'$.subscriptions',json(COALESCE(json_extract(resource_policy,'$.subscriptions'),'{\"existing_ids\":[],\"allow_create\":false}'))),'$.subscriptions.existing_ids[#]',?) WHERE id=? AND COALESCE(json_array_length(resource_policy,'$.subscriptions.existing_ids'),0)<100",
              row.id,
              p.key_id!,
            ),
            ...this.guard(),
          ]
        : []),
    ]);
  }
  async update(
    p: Principal,
    id: string,
    revision: number,
    input: SubscriptionInput,
    checks: SubscriptionChecks | undefined = undefined,
    summary?: { nodeCount: number; generatedAt: string },
    history: SubscriptionHistoryRow[] = [],
  ) {
    await this.write(p, "subscription.updated", id, [
      ...this.keyGuard(p, "subscriptions:write", id),
      ...this.validationGuards(p, checks),
      ...this.subscriptionGuard(p.id, id, revision),
      this.statement(
        "UPDATE subscriptions SET name=?,inputs=?,target=?,template_recipe_id=?,template_version=?,script_recipe_id=?,script_version=?,template_params=?,script_params=?,base_node_count=?,base_generated_at=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=?",
        input.name,
        JSON.stringify(input.inputs),
        input.target,
        input.template?.recipe_id ?? null,
        input.template?.version ?? null,
        input.script?.recipe_id ?? null,
        input.script?.version ?? null,
        input.template?.params === undefined
          ? null
          : JSON.stringify(input.template.params),
        input.script?.params === undefined
          ? null
          : JSON.stringify(input.script.params),
        summary?.nodeCount ?? null,
        summary?.generatedAt ?? null,
        new Date().toISOString(),
        id,
        p.id,
      ),
      ...this.historyStatements(history),
    ]);
  }
  async remove(p: Principal, id: string, revision: number) {
    await this.write(p, "subscription.deleted", id, [
      ...this.keyGuard(p, "subscriptions:write", id),
      ...this.subscriptionGuard(p.id, id, revision),
      this.statement(
        "DELETE FROM subscriptions WHERE id=? AND owner_id=?",
        id,
        p.id,
      ),
      ...this.guard(),
      this.statement(
        "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.subscriptions.existing_ids',json(COALESCE((SELECT json_group_array(value) FROM json_each(resource_policy,'$.subscriptions.existing_ids') WHERE value<>?), '[]'))) WHERE member_id=? AND EXISTS(SELECT 1 FROM json_each(resource_policy,'$.subscriptions.existing_ids') WHERE value=?)",
        id,
        p.id,
        id,
      ),
    ]);
  }
  async setRecord(
    p: Principal,
    id: string,
    revision: number,
    record: string | null,
  ) {
    await this.write(p, "subscription.record_updated", id, [
      ...this.keyGuard(p, "subscriptions:write", id),
      ...this.subscriptionGuard(p.id, id, revision),
      this.statement(
        "UPDATE subscriptions SET record=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=?",
        record,
        new Date().toISOString(),
        id,
        p.id,
      ),
    ]);
  }
  async setStatus(
    p: Principal,
    id: string,
    revision: number,
    status: "active" | "paused",
  ) {
    await this.write(p, "subscription.status_changed", id, [
      ...this.keyGuard(p, "subscriptions:write", id),
      ...this.subscriptionGuard(p.id, id, revision),
      this.statement(
        "UPDATE subscriptions SET status=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=?",
        status,
        new Date().toISOString(),
        id,
        p.id,
      ),
    ]);
  }
  async rotate(
    p: Principal,
    id: string,
    revision: number,
    hash: string,
    sealed: string,
  ) {
    await this.write(p, "subscription.link_rotated", id, [
      ...this.keyGuard(p, "subscriptions:links", id),
      ...this.subscriptionGuard(p.id, id, revision),
      this.statement(
        "UPDATE subscriptions SET token_hash=?,sealed_token=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=?",
        hash,
        sealed,
        new Date().toISOString(),
        id,
        p.id,
      ),
    ]);
  }
  /** Preliminary lookup only. Delivery must recheck this identity inside admission. */
  resolve(hash: string) {
    return this.statement(
      "SELECT s.*,m.role AS owner_role,'default' AS subscription_link_id FROM subscriptions s JOIN members m ON m.id=s.owner_id WHERE s.token_hash=? AND s.default_link_status='active' AND s.status='active' AND m.status='active' UNION ALL SELECT s.*,m.role AS owner_role,l.id AS subscription_link_id FROM subscription_links l JOIN subscriptions s ON s.id=l.subscription_id JOIN members m ON m.id=s.owner_id WHERE l.token_hash=? AND l.status='active' AND s.status='active' AND m.status='active' LIMIT 1",
      hash,
      hash,
    ).first<
      SubscriptionRow & {
        owner_role: Principal["role"];
        subscription_link_id: string;
      }
    >();
  }
}

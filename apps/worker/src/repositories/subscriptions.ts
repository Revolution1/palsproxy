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
  routing?: string | null;
  target: NonNullable<SubscriptionInput["target"]>;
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
export type SubscriptionUpdate = {
  id: string;
  revision: number;
  input: SubscriptionInput & Pick<SubscriptionRow, "target">;
  checks?: SubscriptionChecks;
  summary?: { nodeCount: number; generatedAt: string };
  history: SubscriptionHistoryRow[];
};
export type RecipeApplication = { recipe_id: string; kind: "template" | "script"; version: number };
export type RecipeApplicationTarget = Pick<SubscriptionRow, "id" | "name" | "status" | "revision">;

/** Verify the current credential, ownership and checked dependencies at the commit boundary. */
export class SubscriptionRepository extends CircleRepository {
  validationGuards(
    p: Principal,
    checks?: SubscriptionChecks,
  ): DatabaseStatement[] {
    if (!checks) return [];
    return [
      ...sourceReadGuards(this, p, checks.sources, "member_catalog"),
      ...checks.managed.flatMap((guard) =>
        new ManagedSourceRepository(this.db).currentGuard(p, guard, undefined, "member_catalog"),
      ),
      ...checks.recipes.flatMap((binding) =>
        new RecipeRepository(this.db).readGuards(
          p,
          binding.recipe_id,
          binding.version,
        ),
      ),
      ...(checks.readSubscription
        ? this.subscriptionGuard(p.id, checks.readSubscription.id, checks.readSubscription.revision)
        : []),
    ];
  }
  async assertLink(p: Principal, id: string, revision: number) {
    try {
      await this.db.batch([
        ...this.principalGuard(p),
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

  async readOwned(p: Principal, cursor: string, id?: string) {
    try {
      const result = await this.db.batch([
        ...this.principalGuard(p),
        this.statement(
          `SELECT s.*,(SELECT COUNT(*)+1 FROM subscription_links l WHERE l.subscription_id=s.id) AS link_count FROM subscriptions s WHERE s.owner_id=? AND s.id${id ? "=" : ">"}?
           ORDER BY s.id LIMIT 51`,
          p.id,
          id ?? cursor,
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
  private syncAccess(id: string, checks: SubscriptionChecks | undefined) {
    if (!checks) return [];
    const bindings = new Map<string, {source:string;capacity:number}>();
    for (const source of checks.managed)
      for (const node of source.nodes) {
        const existing = bindings.get(node.node_id);
        if (!existing || existing.source > source.source_id) bindings.set(node.node_id, {source:source.source_id,capacity:node.access_capacity??1000});
      }
    const selection = JSON.stringify([...bindings].map(([node, binding]) => ({ node, ...binding, id: crypto.randomUUID() })));
    return [
      this.statement(`UPDATE subscription_node_access SET retired=1,enabled=0
        WHERE subscription_id=? AND retired=0 AND NOT EXISTS(
          SELECT 1 FROM json_each(?) j WHERE j.value->>'node'=node_id AND j.value->>'source'=source_id)`, id, selection),
      this.statement(`INSERT INTO subscription_node_access(access_id,node_id,source_id,subscription_id,member_id,slot,enabled)
        SELECT j.value->>'id', j.value->>'node',j.value->>'source',s.id,s.owner_id,
         COALESCE((SELECT MIN(a.slot+1) FROM subscription_node_access a
            WHERE a.node_id=j.value->>'node' AND a.retired=0 AND NOT EXISTS(
             SELECT 1 FROM subscription_node_access b WHERE b.node_id=a.node_id AND b.retired=0 AND b.slot=a.slot+1)
             AND EXISTS(SELECT 1 FROM subscription_node_access z WHERE z.node_id=a.node_id AND z.retired=0 AND z.slot=0)),0),
         s.status='active' FROM subscriptions s,json_each(?) j WHERE s.id=? AND NOT EXISTS(
          SELECT 1 FROM subscription_node_access a WHERE a.subscription_id=s.id AND a.node_id=j.value->>'node' AND a.retired=0)`, selection,id),
      this.statement(`INSERT INTO subscription_capacity_guard(ok)
       SELECT 0 FROM json_each(?) j JOIN subscription_node_access a ON a.node_id=j.value->>'node'
       WHERE a.subscription_id=? AND a.retired=0 AND a.slot>=j.value->>'capacity' LIMIT 1`, selection,id),
    ];
  }
  async create(
    p: Principal,
    row: SubscriptionRow,
    checks: SubscriptionChecks | undefined = undefined,
    history: SubscriptionHistoryRow[] = [],
  ) {
    // Ownership comes from the authenticated principal, never a request's owner_id.
    await this.write(p, "subscription.created", row.id, [
      ...new UsageBudgetRepository(this.db).resourceGuard(
        p.id,
        "subscriptions",
      ),
      ...this.validationGuards(p, checks),
      this.statement(
        "INSERT INTO subscriptions(id,owner_id,name,inputs,routing,target,status,revision,token_hash,sealed_token,created_at,updated_at,template_recipe_id,template_version,base_node_count,base_generated_at,script_recipe_id,script_version,template_params,script_params) VALUES(?,?,?,?,?,?,'active',1,?,?,?,?,?,?,?,?,?,?,?,?)",
        row.id,
        p.id,
        row.name,
        row.inputs,
        row.routing ?? null,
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
      ...this.syncAccess(row.id, checks),
      ...this.historyStatements(history),
    ]);
  }
  async update(
    p: Principal,
    id: string,
    revision: number,
    input: SubscriptionUpdate["input"],
    checks?: SubscriptionChecks,
    summary?: SubscriptionUpdate["summary"],
    history: SubscriptionHistoryRow[] = [],
  ) {
    await this.write(p, "subscription.updated", id, this.updateStatements(p, {
      id, revision, input, checks, summary, history,
    }));
  }
  private updateStatements(p: Principal, change: SubscriptionUpdate) {
    const { id, revision, input, checks, summary, history } = change;
    return [
      ...this.validationGuards(p, checks),
      ...this.subscriptionGuard(p.id, id, revision),
      this.statement(
        "UPDATE subscriptions SET name=?,inputs=?,routing=?,target=?,template_recipe_id=?,template_version=?,script_recipe_id=?,script_version=?,template_params=?,script_params=?,base_node_count=?,base_generated_at=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=?",
        input.name,
        JSON.stringify(input.inputs),
        input.routing ? JSON.stringify(input.routing) : null,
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
      ...this.syncAccess(id, checks),
      ...this.historyStatements(history),
    ];
  }
  private applicationFilter(owner: string, application: RecipeApplication) {
    const prefix = application.kind === "script" ? "script" : "template";
    return {
      sql: `owner_id=? AND ${prefix}_recipe_id=? AND ${prefix}_version<>?`,
      args: [owner, application.recipe_id, application.version],
    };
  }
  async applicationTargets(p: Principal, application: RecipeApplication) {
    const filter = this.applicationFilter(p.id, application);
    try {
      const results = await this.db.batch<RecipeApplicationTarget>([
        ...this.principalGuard(p),
        this.statement(
          `SELECT id,name,status,revision FROM subscriptions WHERE ${filter.sql} ORDER BY id`,
          ...filter.args,
        ),
      ]);
      return results.at(-1)!.results;
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("forbidden", 403, "无法更新全部受影响的订阅。");
      throw error;
    }
  }
  async applyRecipe(p: Principal, application: RecipeApplication, changes: SubscriptionUpdate[]) {
    const filter = this.applicationFilter(p.id, application);
    const guard = crypto.randomUUID();
    await this.write(p, "recipe.applied", application.recipe_id, [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok)
         SELECT ?,CASE WHEN ?=(SELECT json_group_array(json_array(id,revision))
           FROM (SELECT id,revision FROM subscriptions WHERE ${filter.sql} ORDER BY id)) THEN 1 ELSE 0 END`,
        guard,
        JSON.stringify(changes.map(({ id, revision }) => [id, revision])),
        ...filter.args,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      ...changes.flatMap((change) => [
        ...this.updateStatements(p, change),
        this.auditPrincipal(p, "subscription.updated", change.id),
      ]),
    ]);
  }
  async remove(p: Principal, id: string, revision: number) {
    await this.write(p, "subscription.deleted", id, [
      ...this.subscriptionGuard(p.id, id, revision),
      this.statement(
        "DELETE FROM subscriptions WHERE id=? AND owner_id=?",
        id,
        p.id,
      ),
      ...this.guard(),
    ]);
  }
  async setStatus(
    p: Principal,
    id: string,
    revision: number,
    status: "active" | "paused",
  ) {
    await this.write(p, "subscription.status_changed", id, [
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
    links: { id: string; hash: string; sealed: string }[] = [],
  ) {
    const now = new Date().toISOString();
    await this.write(p, "subscription.link_rotated", id, [
      ...this.subscriptionGuard(p.id, id, revision),
      this.statement(
        "UPDATE subscriptions SET token_hash=?,sealed_token=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=?",
        hash,
        sealed,
        now,
        id,
        p.id,
      ),
      this.statement(
        "UPDATE subscription_links SET token_hash=j.value->>'hash',sealed_token=j.value->>'sealed',updated_at=? FROM json_each(?) j WHERE subscription_id=? AND subscription_links.id=j.value->>'id'",
        now, JSON.stringify(links), id,
      ),
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,0 WHERE changes()<>? OR (SELECT COUNT(*) FROM subscription_links WHERE subscription_id=?)<>?",
        crypto.randomUUID(), links.length, id, links.length,
      ),
      // 2 only exists within this transaction. Preserve the assigned slot and
      // pause state, while keeping prior identity mappings for late samples.
      this.statement("UPDATE subscription_node_access SET retired=2 WHERE subscription_id=? AND retired=0",id),
      this.statement(`INSERT INTO subscription_node_access(access_id,node_id,source_id,subscription_id,member_id,slot,enabled)
       SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-8'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))),
        node_id,source_id,subscription_id,member_id,slot,enabled FROM subscription_node_access WHERE subscription_id=? AND retired=2`,id),
      this.statement("UPDATE subscription_node_access SET retired=1,enabled=0 WHERE subscription_id=? AND retired=2",id),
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

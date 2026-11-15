import { sourceReadAccess } from "./source-access.ts";
import type { SourceRepository } from "./sources.ts";
import type { ReadPrincipal } from "../services/principal.ts";

/** Recheck both source state and the key's live grants at the final transaction boundary. */
export function sourceReadGuards(
  repo: Pick<SourceRepository, "statement">,
  p: ReadPrincipal,
  candidates: { id: string; revision: number }[],
) {
  const access = sourceReadAccess(p);
  return candidates.flatMap((source) => {
    const guard = crypto.randomUUID();
    const key =
      p.kind === "key"
        ? "AND EXISTS(SELECT 1 FROM api_keys k WHERE k.member_id=? AND k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='sources:read') AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.sources.existing_ids') WHERE value=s.id))"
        : "";
    return [
      repo.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM sources s JOIN members m ON m.id=s.owner_id WHERE s.id=? AND s.revision=? AND s.status='active' AND s.distribution_paused=0 AND ${access.sql} ${key}) THEN 1 ELSE 0 END`,
        guard,
        source.id,
        source.revision,
        ...access.args,
        ...(p.kind === "key" ? [p.id, p.hash] : []),
      ),
      repo.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  });
}

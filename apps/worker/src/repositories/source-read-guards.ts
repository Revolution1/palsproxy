import { sourceReadAccess } from "./source-access.ts";
import type { SourceRepository } from "./sources.ts";
import type { ReadPrincipal } from "../services/principal.ts";

/** Recheck source state and the member’s current sharing access at the final transaction boundary. */
export function sourceReadGuards(
  repo: Pick<SourceRepository, "statement">,
  p: ReadPrincipal,
  candidates: { id: string; revision: number }[],
  _accessMode?: "member_catalog",
) {
  const access = sourceReadAccess(p);
  return candidates.flatMap((source) => {
    const guard = crypto.randomUUID();
    return [
      repo.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM sources s JOIN members m ON m.id=s.owner_id WHERE s.id=? AND s.revision=? AND s.status='active' AND s.distribution_paused=0 AND ${access.sql}) THEN 1 ELSE 0 END`,
        guard,
        source.id,
        source.revision,
        ...access.args,
      ),
      repo.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  });
}

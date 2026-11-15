import type { Bindings } from "../types.ts";
import { PgNativeAcme } from "./postgres/native-acme.ts";
import type { Database } from "../database/port.ts";

import { certificateOrderClaimSchema, certificateOrderURLSchema, z } from "@palsproxy/contracts";
import { AcmeClientError } from "../adapters/acme-client.ts";

type Claim = z.infer<typeof certificateOrderClaimSchema>;
type Row = { claim_id: string; input_sha256: string; state: "submitted" | "order_known"; order_url: string | null };

/** Internal executor journal. User authorization remains in the existing service.
 * A successful insert, not a lease or timeout, grants one newOrder attempt.
 */
export class NativeAcmeOrdersRepository {
  readonly db: Database;
  readonly pg?: PgNativeAcme;
  constructor(db: Database, env?: Bindings) { this.db = db; if (env?.DATABASE_PROVIDER === "postgres") this.pg = new PgNativeAcme(env); }

  private async digest(input: Claim) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(certificateOrderClaimSchema.parse(input))));
    return [...new Uint8Array(bytes)].map(v => v.toString(16).padStart(2, "0")).join("");
  }

  async read(input: Claim) {
    const row = this.pg ? await this.pg.call<Row | null>("native_order_read", {id: input.request_id}) : await this.db.prepare("SELECT claim_id,input_sha256,state,order_url FROM certificate_native_orders WHERE request_id=?")
      .bind(input.request_id).first<Row>();
    if (!row) return null;
    if (row.claim_id !== input.claim_id || row.input_sha256 !== await this.digest(input)) throw new AcmeClientError();
    return row;
  }

  async claim(input: Claim) {
    const hash = await this.digest(input);
    const result = this.pg ? await this.pg.call<{meta:{changes:number}}>("native_order_claim", {input, hash}) : await this.db.prepare(`INSERT INTO certificate_native_orders(request_id,claim_id,input_sha256,state,created_at,updated_at)
      SELECT o.request_id,o.claim_id,?,'submitted',unixepoch(),unixepoch()
      FROM certificate_orders o JOIN certificate_tasks c ON c.id=o.request_id
      WHERE o.request_id=? AND o.claim_id=? AND o.state='submitted'
        AND o.issuer_origin=? AND o.issuer_id=? AND o.account_url=? AND o.account_key_sha256=?
        AND o.csr_sha256=? AND c.csr_sha256=? AND c.machine_id=? AND c.node_id=? AND c.node_revision=? AND c.server_name=? AND c.state='csr_ready'
      ON CONFLICT(request_id) DO NOTHING`)
      .bind(hash, input.request_id, input.claim_id, input.issuer_origin, input.issuer_id, input.account_url, input.account_key_sha256,
        input.csr_sha256, input.csr_sha256, input.machine_id, input.node_id, input.node_revision, input.server_name).run();
    const row = await this.read(input);
    if (!row) throw new AcmeClientError();
    return { row, owned: result.meta.changes === 1 };
  }

  async record(input: Claim, orderURL: string) {
    certificateOrderURLSchema.parse(orderURL);
    if (new URL(orderURL).origin !== new URL(input.account_url).origin) throw new AcmeClientError();
    const hash = await this.digest(input);
    if (this.pg) await this.pg.call("native_order_record", {input, hash, orderURL});
    else await this.db.prepare(`UPDATE certificate_native_orders SET state='order_known',order_url=?,updated_at=unixepoch()
      WHERE request_id=? AND claim_id=? AND input_sha256=? AND state='submitted'`)
      .bind(orderURL, input.request_id, input.claim_id, hash).run();
    const row = await this.read(input);
    if (row?.state !== "order_known" || row.order_url !== orderURL) throw new AcmeClientError();
    return row;
  }
}

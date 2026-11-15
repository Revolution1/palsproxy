import type { Bindings } from "../types.ts";
import { PgNativeAcme } from "./postgres/native-acme.ts";
import type { Database } from "../database/port.ts";

import { certificateChallengeClaimSchema, certificateOrderClaimSchema, certificateChallengeReceiptSchema, certificateIssuanceReceiptSchema } from "@palsproxy/contracts";
import { AcmeClientError } from "../adapters/acme-client.ts";
type Kind = "challenge" | "issuance";

export class NativeAcmeActionsRepository {
  readonly db: Database;
  readonly pg?: PgNativeAcme;
  constructor(db: Database, env?: Bindings) { this.db = db; if (env?.DATABASE_PROVIDER === "postgres") this.pg = new PgNativeAcme(env); }
  private async input(kind: Kind, raw: unknown) {
    const parsed = (kind === "challenge" ? certificateChallengeClaimSchema : certificateOrderClaimSchema).parse(raw);
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(parsed))))].map(v => v.toString(16).padStart(2, "0")).join("");
    return { parsed, hash };
  }
  private receipt(kind: Kind, raw: unknown, input: ReturnType<typeof certificateOrderClaimSchema.parse>) {
    const receipt = (kind === "challenge" ? certificateChallengeReceiptSchema : certificateIssuanceReceiptSchema).parse(raw);
    for (const key of ["request_id", "claim_id", "issuer_id", "issuer_origin", "account_url", "account_key_sha256", "csr_sha256"] as const)
      if (receipt[key] !== input[key]) throw new AcmeClientError();
    if (kind === "challenge") {
      const claim = certificateChallengeClaimSchema.parse(input);
      if (JSON.stringify(certificateChallengeReceiptSchema.parse(receipt).proof) !== JSON.stringify(claim.proof)) throw new AcmeClientError();
    }
    return receipt;
  }
  async read(kind: Kind, raw: unknown) {
    const { parsed, hash } = await this.input(kind, raw);
    const row = this.pg ? await this.pg.call<{input_sha256:string;receipt_json:string} | null>("native_action_read", {id:parsed.request_id,kind}) : await this.db.prepare("SELECT input_sha256,receipt_json FROM certificate_native_actions WHERE request_id=? AND kind=?")
      .bind(parsed.request_id, kind).first<{ input_sha256: string; receipt_json: string }>();
    if (!row) return null;
    if (row.input_sha256 !== hash) throw new AcmeClientError();
    return this.receipt(kind, JSON.parse(row.receipt_json), parsed);
  }
  async claim(kind: Kind, raw: unknown, receipt: unknown) {
    const { parsed, hash } = await this.input(kind, raw);
    const checked = this.receipt(kind, receipt, parsed);
    const table = kind === "challenge" ? "certificate_challenge_operations" : "certificate_issuance_operations";
    const result = this.pg ? await this.pg.call<{meta:{changes:number}}>("native_action_claim", {input:parsed,hash,kind,receipt:checked}) : await this.db.prepare(`INSERT INTO certificate_native_actions(request_id,kind,input_sha256,receipt_json,created_at,updated_at)
      SELECT o.request_id,?,?,?,unixepoch(),unixepoch() FROM certificate_native_orders o
      WHERE o.request_id=? AND o.claim_id=? AND o.state='order_known' AND o.order_url=?
      AND EXISTS(SELECT 1 FROM ${table} s WHERE s.request_id=o.request_id AND s.state='submitted')
      ON CONFLICT(request_id,kind) DO NOTHING`)
      .bind(kind, hash, JSON.stringify(checked), parsed.request_id, parsed.claim_id, checked.order_url).run();
    const saved = await this.read(kind, raw);
    if (!saved) throw new AcmeClientError();
    return { owned: result.meta.changes === 1, receipt: saved };
  }
  async record(kind: Kind, raw: unknown, receipt: unknown) {
    const { parsed, hash } = await this.input(kind, raw);
    const checked = this.receipt(kind, receipt, parsed);
    const original = await this.read(kind, raw);
    if (!original || original.order_url !== checked.order_url) throw new AcmeClientError();
    const field = kind === "challenge" ? "acceptance_state" : "issuance_state";
    if (this.pg) await this.pg.call("native_action_record", {input:parsed,hash,kind,receipt:checked});
    else await this.db.prepare(`UPDATE certificate_native_actions SET receipt_json=?,updated_at=unixepoch()
      WHERE request_id=? AND kind=? AND input_sha256=? AND json_extract(receipt_json,'$.${field}')='submitted'`)
      .bind(JSON.stringify(checked), parsed.request_id, kind, hash).run();
    const saved = await this.read(kind, raw);
    if (!saved || JSON.stringify(saved) !== JSON.stringify(checked)) throw new AcmeClientError();
    return saved;
  }
}

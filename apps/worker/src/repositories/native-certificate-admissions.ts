import type { Bindings } from "../types.ts";
import { PgNativeAcme } from "./postgres/native-acme.ts";
import type { Database } from "../database/port.ts";

import {
  certificateOrderClaimSchema,
  certificateIssuedChainSchema,
} from "@palsproxy/contracts";
import { AcmeClientError } from "../adapters/acme-client.ts";
type Input = ReturnType<typeof certificateOrderClaimSchema.parse>;
type Candidate = ReturnType<typeof certificateIssuedChainSchema.parse>;
type Row = {
  input_sha256: string;
  trust_sha256: string;
  state: "identity_checked" | "verified";
  candidate_json: string;
  anchor_index: number;
  valid_until: number | null;
};
const sha = async (text: string) =>
  [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
    ),
  ]
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");

/** Private checkpoint, not an issued receipt or a publicly deliverable chain. */
export class NativeCertificateAdmissionsRepository {
  readonly db: Database;
  readonly pg?: PgNativeAcme;
  readonly trust: string;
  constructor(db: Database, trust: string, env?: Bindings) {
    this.db = db;
    if (env?.DATABASE_PROVIDER === "postgres") this.pg = new PgNativeAcme(env);
    this.trust = trust;
  }
  private async pins(raw: Input) {
    const input = certificateOrderClaimSchema.parse(raw);
    return {
      input,
      inputHash: await sha(JSON.stringify(input)),
      trustHash: await sha(this.trust),
    };
  }
  async read(raw: Input) {
    const { input, inputHash, trustHash } = await this.pins(raw);
    const row = this.pg ? await this.pg.call<Row | null>("native_admission_read", {id:input.request_id}) : await this.db
      .prepare(
        "SELECT input_sha256,trust_sha256,state,candidate_json,anchor_index,valid_until FROM certificate_native_admissions WHERE request_id=?",
      )
      .bind(input.request_id)
      .first<Row>();
    if (!row) return null;
    if (row.input_sha256 !== inputHash || row.trust_sha256 !== trustHash)
      throw new AcmeClientError();
    const candidate = certificateIssuedChainSchema.parse(
      JSON.parse(row.candidate_json),
    );
    for (const key of [
      "request_id",
      "machine_id",
      "node_id",
      "node_revision",
      "server_name",
      "csr_sha256",
    ] as const)
      if (candidate[key] !== input[key]) throw new AcmeClientError();
    return {
      state: row.state,
      candidate,
      validUntil: row.valid_until,
      anchorIndex: row.anchor_index,
    };
  }
  async retain(raw: Input, value: Candidate) {
    const { input, inputHash, trustHash } = await this.pins(raw),
      candidate = certificateIssuedChainSchema.parse(value);
    if (this.pg) await this.pg.call("native_admission_retain", {input,inputHash,trustHash,candidate});
    else await this.db
      .prepare(
        `INSERT INTO certificate_native_admissions(request_id,input_sha256,trust_sha256,state,candidate_json,created_at,updated_at)
      VALUES(?,?,?,'identity_checked',?,unixepoch(),unixepoch()) ON CONFLICT(request_id) DO NOTHING`,
      )
      .bind(input.request_id, inputHash, trustHash, JSON.stringify(candidate))
      .run();
    const saved = await this.read(input);
    if (!saved || JSON.stringify(saved.candidate) !== JSON.stringify(candidate))
      throw new AcmeClientError();
    return saved;
  }
  async verify(raw: Input, validUntil: number, anchorIndex: number) {
    if (!Number.isSafeInteger(validUntil) || validUntil <= Date.now())
      throw new AcmeClientError();
    const { input, inputHash, trustHash } = await this.pins(raw);
    if (this.pg) await this.pg.call("native_admission_verify", {input,inputHash,trustHash,validUntil,anchorIndex});
    else await this.db
      .prepare(
        `UPDATE certificate_native_admissions SET state='verified',valid_until=?,updated_at=unixepoch()
      WHERE request_id=? AND input_sha256=? AND trust_sha256=? AND state='identity_checked' AND anchor_index=?`,
      )
      .bind(validUntil, input.request_id, inputHash, trustHash, anchorIndex)
      .run();
    const saved = await this.read(input);
    if (saved?.state !== "verified" || saved.validUntil !== validUntil)
      throw new AcmeClientError();
    return saved;
  }
  async nextAnchor(raw: Input, anchorIndex: number) {
    const { input, inputHash, trustHash } = await this.pins(raw);
    if (this.pg) await this.pg.call("native_admission_next", {input,inputHash,trustHash,anchorIndex});
    else await this.db
      .prepare(
        `UPDATE certificate_native_admissions SET anchor_index=anchor_index+1,updated_at=unixepoch()
      WHERE request_id=? AND input_sha256=? AND trust_sha256=? AND state='identity_checked' AND anchor_index=?`,
      )
      .bind(input.request_id, inputHash, trustHash, anchorIndex)
      .run();
    const saved = await this.read(input);
    if (
      !saved ||
      (saved.state !== "verified" && saved.anchorIndex <= anchorIndex)
    )
      throw new AcmeClientError();
    return saved;
  }
}

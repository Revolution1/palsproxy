import { PgDNSConnections } from "../repositories/postgres/dns-connections.ts";
import {
  dnsCredentialPurpose as purpose,
  decodeDNSCredential,
} from "./dns-credential.ts";
import {
  dnsConnectionCreateSchema,
  dnsConnectionRotateSchema,
  z,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { DNSConnectionsRepository } from "../repositories/dns-connections.ts";
import { seal } from "../crypto/secrets.ts";
import { idempotent } from "./idempotency.ts";
import { nowSeconds } from "./auth.ts";
import { AppError } from "./errors.ts";
export class DNSConnectionsService {
  readonly repo: Pick<
    DNSConnectionsRepository,
    | "list"
    | "read"
    | "create"
    | "replace"
    | "credential"
    | "receipt"
    | "readReceipt"
    | "cleanReceipts"
  >;
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    if (p.kind !== "session" && p.kind !== "key")
      throw new AppError("forbidden", 403, "此身份不能管理 DNS 授权。");
    this.env = env;
    this.p = p;
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgDNSConnections(env, p)
        : new DNSConnectionsRepository(env.DB);
  }
  private id(id: string) {
    if (!z.uuid().safeParse(id).success)
      throw new AppError("invalid_input", 400, "授权 ID 无效。");
  }
  private version(revision: number) {
    if (!Number.isSafeInteger(revision) || revision < 1)
      throw new AppError("invalid_input", 400, "授权版本无效。");
  }
  list(cursor: string) {
    if (cursor) this.id(cursor);
    return this.repo.list(this.p, cursor);
  }
  read(id: string) {
    this.id(id);
    return this.repo.read(this.p, id);
  }
  async create(input: unknown, key?: string) {
    const parsed = dnsConnectionCreateSchema.safeParse(input);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "DNS 授权信息无效。");
    const data = {
      ...parsed.data,
      names: [...new Set(parsed.data.names)].sort(),
    };
    return idempotent(
      this.env,
      this.repo,
      this.p,
      "POST /dns-connections",
      key,
      data,
      async (prepare) => {
        const id = crypto.randomUUID(),
          { token, ...safe } = data;
        const sealed = await seal(
          this.env.DATA_ENCRYPTION_KEY,
          token,
          purpose(id, this.p.id, 1),
        );
        const response = { id };
        await prepare(response, "dns_connection", id);
        await this.repo.create(this.p, id, safe, sealed, nowSeconds());
        return response;
      },
    );
  }
  async rotate(id: string, revision: number, input: unknown, key?: string) {
    this.id(id);
    this.version(revision);
    const parsed = dnsConnectionRotateSchema.safeParse(input);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "DNS 授权信息无效。");
    return idempotent(
      this.env,
      this.repo,
      this.p,
      `PUT /dns-connections/${id}/credential`,
      key,
      { revision, ...parsed.data },
      async (prepare) => {
        const sealed = await seal(
            this.env.DATA_ENCRYPTION_KEY,
            parsed.data.token,
            purpose(id, this.p.id, revision + 1),
          ),
          response = { ok: true as const };
        await prepare(response, "dns_connection", id);
        await this.repo.replace(this.p, id, revision, sealed, nowSeconds());
        return response;
      },
    );
  }
  async revoke(id: string, revision: number, key?: string) {
    this.id(id);
    this.version(revision);
    return idempotent(
      this.env,
      this.repo,
      this.p,
      `POST /dns-connections/${id}/revoke`,
      key,
      { revision },
      async (prepare) => {
        const response = { ok: true as const };
        await prepare(response, "dns_connection_revocation", id);
        await this.repo.replace(this.p, id, revision, null, nowSeconds());
        return response;
      },
    );
  }
  // Not routed: decrypted values are only for the provider operation executor.
  async providerGrant(id: string, revision: number) {
    this.id(id);
    this.version(revision);
    const row = await this.repo.credential(this.p, id, revision);
    return decodeDNSCredential(this.env, row);
  }
}

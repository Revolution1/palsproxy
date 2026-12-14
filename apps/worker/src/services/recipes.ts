import { parseTemplateSource } from "@palsproxy/subscriptions/template-source";
import { recipesResponseSchema } from "@palsproxy/contracts";
import {
  recipeCreateSchema,
  recipeBundleSchema,
  recipeVersionSchema,
  recipeVersionContentSchema,
  z,
} from "@palsproxy/contracts";
import { recipeStore, type RecipeStore } from "../repositories/recipe-store.ts";
import { seal, unseal } from "../crypto/secrets.ts";
import { idempotent, type PrepareReceipt } from "./idempotency.ts";
import { AppError } from "./errors.ts";
import type { Principal } from "./principal.ts";
import type { Bindings } from "../types.ts";
function validateTemplate(payload: z.infer<typeof recipeBundleSchema>["payload"]) {
  if (payload.kind !== "template" || payload.format !== "yaml") return;
  try {
    parseTemplateSource(payload);
  } catch {
    throw new AppError("invalid_recipe_template", 400, "YAML 模板格式无效。");
  }
}

/** Upload only. Stored is not executable, validated for a client, or applied to any subscription. */
export class RecipeService {
  readonly env: Bindings;
  readonly p: Principal;
  readonly repo: RecipeStore;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
    this.repo = recipeStore(env, p);
  }
  private purpose(id: string, version: number) {
    return JSON.stringify(["recipe", this.p.id, id, version]);
  }
  async create(raw: unknown, key?: string) {
    const parsed = recipeCreateSchema.safeParse(raw);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "编排上传格式无效。");
    validateTemplate(parsed.data.bundle.payload);
    return idempotent(
      this.env,
      this.repo,
      this.p,
      "POST /recipes",
      key,
      parsed.data,
      (prepare) => this.persistNew(parsed.data, prepare),
    );
  }
  async persistNew(
    data: z.infer<typeof recipeCreateSchema>,
    prepare: PrepareReceipt,
    check?: import("../repositories/recipe-checks.ts").RecipeCopyCheck,
  ) {
    const id = crypto.randomUUID(),
      version = 1;
    const ciphertext = await seal(
      this.env.DATA_ENCRYPTION_KEY,
      JSON.stringify(data.bundle),
      this.purpose(id, version),
    );
    const response = recipeVersionSchema.parse({
      id,
      name: data.name,
      kind: data.bundle.payload.kind,
      version,
      revision: 1,
      created_at: new Date().toISOString(),
      state: "stored",
    });
    await prepare(response, "recipe", id);
    await this.repo.create(
      this.p,
      { id, name: response.name, kind: response.kind, ciphertext },
      response.created_at,
      check,
    );
    return response;
  }
  async append(id: string, revision: number, raw: unknown, key?: string) {
    const parsed = recipeBundleSchema.safeParse(raw);
    if (
      !parsed.success ||
      !z.uuid().safeParse(id).success ||
      !Number.isSafeInteger(revision) ||
      revision < 1 ||
      revision >= Number.MAX_SAFE_INTEGER
    )
      throw new AppError("invalid_input", 400, "编排版本上传格式无效。");
    validateTemplate(parsed.data.payload);
    return idempotent(
      this.env,
      this.repo,
      this.p,
      "POST /recipes/" + id + "/versions",
      key,
      { revision, bundle: parsed.data },
      async (prepare) => {
        const previous = await this.repo.head(this.p, id);
        if (
          previous.revision !== revision ||
          previous.last_version >= Number.MAX_SAFE_INTEGER
        )
          throw new AppError(
            "revision_conflict",
            409,
            "资产修订已改变或版本号已达上限。",
          );
        if (previous.kind !== parsed.data.payload.kind)
          throw new AppError("invalid_input", 400, "不能更改编排类型。");
        const version = previous.last_version + 1,
          ciphertext = await seal(
            this.env.DATA_ENCRYPTION_KEY,
            JSON.stringify(parsed.data),
            this.purpose(id, version),
          );
        const response = recipeVersionSchema.parse({
          id,
          name: previous.name,
          kind: previous.kind,
          version,
          revision: revision + 1,
          created_at: new Date().toISOString(),
          state: "stored",
        });
        await prepare(response, "recipe", id);
        await this.repo.append(
          this.p,
          id,
          revision,
          ciphertext,
          response.created_at,
        );
        return response;
      },
    );
  }
  async read(id: string, version: number) {
    if (
      !z.uuid().safeParse(id).success ||
      !Number.isSafeInteger(version) ||
      version < 1
    )
      throw new AppError("invalid_input", 400, "编排版本无效。");
    const row = await this.repo.version(this.p, id, version);
    const bundle = recipeBundleSchema.parse(
      JSON.parse(
        await unseal(
          this.env.DATA_ENCRYPTION_KEY,
          row.content_ciphertext,
          this.purpose(id, version),
        ),
      ),
    );
    const current = await this.repo.version(this.p, id, version);
    return recipeVersionContentSchema.parse({
      latest_version: current.latest_version,
      revision: current.revision,
      previous_version: current.previous_version,
      next_version: current.next_version,
      id: row.id,
      name: row.name,
      kind: row.kind,
      version: row.version,
      created_at: row.created_at,
      state: "stored",
      bundle,
    });
  }
  async list(cursor = "", kind?: string) {
    if (kind !== undefined && kind !== "template" && kind !== "script")
      throw new AppError("invalid_input", 400, "资产类型无效。");
    if (cursor && !z.uuid().safeParse(cursor).success)
      throw new AppError("invalid_input", 400, "游标无效。");
    const rows = await this.repo.list(this.p, cursor, kind);
    return recipesResponseSchema.parse({
      // All accepted historical/current bundles have these literal target and SDK contracts.
      items: rows.slice(0, 50).map((row) => ({
        ...row,
        target: recipeBundleSchema.shape.target.value,
        sdk_version: recipeBundleSchema.shape.sdk_version.value,
      })),
      next_cursor: rows.length > 50 ? rows[49].id : null,
    });
  }
}

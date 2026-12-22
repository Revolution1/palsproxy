import { readProjection } from "../repositories/source-catalog.ts";
import { sourceRefreshStore } from "../repositories/source-refresh-store.ts";
import { executeSourceSync } from "./source-sync-execution.ts";
import { sourceIdentities } from "./source-identities.ts";
import {
  sourceUpstreamHeadersSchema,
  type SourceUpstreamHeaders,
} from "@palsproxy/contracts";
import { SourceFetcher, UpstreamHttpError } from "../adapters/source-fetch.ts";
import { nowSeconds } from "./auth.ts";
import type { Bindings } from "../types.ts";
import type {
  SourceInput,
  SourceEdit,
  ManualNode,
  Source,
  SourceImportFormat,
} from "@palsproxy/contracts";
import { sourceSyncStore } from "../repositories/source-sync-store.ts";
import { authStore } from "../repositories/identity.ts";
import { type Principal } from "./principal.ts";
import { idempotent } from "./idempotency.ts";
import { seal, unseal } from "../crypto/secrets.ts";
import { AppError, usageConstraintError } from "./errors.ts";
import {
  SourceContentService,
  headerNames,
  snapshotContent,
} from "./source-content.ts";
import type { SourceSyncJob } from "../repositories/source-sync.ts";
export class SourceService extends SourceContentService {

  async create(input: SourceInput, key?: string) {
    if (input.kind === "subscription_url" && input.refresh_interval_seconds === undefined)
      input = { ...input, refresh_interval_seconds: 21600 };

    return idempotent(
      this.env,
      this.repo,
      this.p,
      "POST /sources",
      key,
      input,
      async (prepare) => {
        const id = crypto.randomUUID(),
          imported = input.kind === "subscription_text"
            ? this.importText(input.content)
            : input.kind === "imported_nodes"
              ? {
                  nodes: input.nodes,
                  upstreamGroups: new Map(input.upstream_groups),
                  upstreamPolicies: input.upstream_policies,
                  upstreamRoutes: new Map(input.upstream_routes),
                }
              : undefined,
          nodes = input.kind === "manual" ? input.nodes : imported?.nodes ?? [],
          snapshot = await this.snapshot(id, nodes, [], imported);
        const job =
          input.kind === "subscription_url"
            ? await this.syncJob(id, 1, undefined, true)
            : undefined;
        const sealedUrl =
          input.kind === "subscription_url"
            ? await seal(
                this.env.DATA_ENCRYPTION_KEY,
                input.url,
                JSON.stringify(["source-url", id]),
              )
            : undefined;
        const headers =
          input.kind === "subscription_url"
            ? input.upstream_headers
            : undefined;
        const sealedHeaders =
          headers === undefined
            ? undefined
            : await this.sealHeaders(id, headers);
        const result: Source = {
          id,
          purposes: [],
          owner_id: this.p.id,
          owner_name: await this.repo.ownerName(this.p.id),
          name: input.name,
          kind: input.kind === "subscription_url" ? "subscription_url" : "manual",
          refresh_paused: false,
          distribution_paused: false,
          managed_machine_id: null,
          remote: job
            ? {
                last_success_at: null,
                checked_at: null,
                last_error: null,
                format: null,
                input_format:
                  input.kind === "subscription_url"
                    ? (input.input_format ?? "auto")
                    : "auto",
                header_names: headerNames(headers),
                ...(input.kind === "subscription_url" &&
                input.refresh_interval_seconds != null
                  ? {
                      refresh: {
                        interval_seconds: input.refresh_interval_seconds,
                        status: "active" as const,
                        authorization:
                          this.p.kind === "key"
                            ? ("key" as const)
                            : ("owner" as const),
                        next_run_at:
                          job.created_at + input.refresh_interval_seconds,
                        last_attempt_at: null,
                        consecutive_failures: 0,
                        blocked_reason: null,
                      },
                    }
                  : {}),
                sync: {
                  id: job.id,
                  state: "queued",
                  created_at: job.created_at,
                  started_at: null,
                  finished_at: null,
                  error_code: null,
                },
              }
            : null,
          sharing: input.sharing,
          record: input.record,
          status: "active",
          revision: 1,
          snapshot_id: snapshot.id,
          ...readProjection(JSON.parse(snapshot.safe_nodes)),
          created_at: new Date().toISOString(),
        };
        await prepare(result, "source", id);
        await this.repo.create(
          this.p,
          result,
          snapshot,
          sealedUrl,
          await this.repo.plan(
            this.p,
            id,
            await sourceIdentities(
              this.env.DATA_ENCRYPTION_KEY,
              this.p.id,
              nodes,
              input.kind === "subscription_url" ? input.url : undefined,
              headers?.Authorization,
            ),
          ),
          job,
          input.distribution,
          sealedHeaders,
        );
        return result;
      },
    );
  }
  async update(id: string, revision: number, input: SourceEdit) {
    const current = await this.owned(id);
    if (current.kind === "managed" && input.record !== undefined && JSON.stringify(current.record) !== JSON.stringify(input.record))
      throw new AppError("source_kind_mismatch", 400, "自建来源的记录请在服务器详情中维护。");
    const changed =
      JSON.stringify(current.sharing) !== JSON.stringify(input.sharing);
    await this.repo.update(
      this.p,
      id,
      revision,
      input,
      changed,
      current.status !== input.status,
    );
  }
  async record(id: string, revision: number, input: Source["record"]) {
    const source = await this.owned(id);
    if (source.kind === "managed")
      throw new AppError("source_kind_mismatch", 400, "自建来源的记录请在服务器详情中维护。");
    await this.repo.record(this.p, id, revision, input);
  }
  async importSettings(
    id: string,
    revision: number,
    input: {
      input_format: SourceImportFormat;
      upstream_headers?: SourceUpstreamHeaders;
      refresh_interval_seconds?: number | null;
    },
  ) {
    const source = await this.owned(id);
    if (source.kind !== "subscription_url")
      throw new AppError(
        "source_kind_mismatch",
        400,
        "仅订阅 URL 来源有导入设置。",
      );
    const needsRefresh = input.input_format !== (source.remote?.input_format ?? "auto") ||
      input.upstream_headers !== undefined;
    if (needsRefresh && source.refresh_paused)
      throw new AppError("source_refresh_paused", 409, "请先恢复来源刷新。");
    const job = needsRefresh ? await this.syncJob(id, revision + 1) : undefined;
    let headers;
    if (input.upstream_headers !== undefined) {
      const remote = await this.repo.remote(id);
      if (!remote)
        throw new AppError("storage_unavailable", 503, "来源配置不可用。");
      const url = await unseal(
        this.env.DATA_ENCRYPTION_KEY,
        remote.sealed_url,
        JSON.stringify(["source-url", id]),
      );
      headers = {
        sealed: await this.sealHeaders(id, input.upstream_headers),
        names: headerNames(input.upstream_headers),
        snapshotId: source.snapshot_id,
        identities: await this.repo.plan(
          this.p,
          id,
          await sourceIdentities(
            this.env.DATA_ENCRYPTION_KEY,
            this.p.id,
            [],
            url,
            input.upstream_headers.Authorization,
          ),
        ),
      };
    }
    await this.repo.importSettings(
      this.p,
      id,
      revision,
      input.input_format,
      headers,
      input.refresh_interval_seconds,
      job,
    );
    return job?.id;
  }
  async syncJob(
    id: string,
    revision: number,
    newURL?: string,
    creating = false,
    headers?: SourceUpstreamHeaders,
  ): Promise<SourceSyncJob> {
    const jobId = crypto.randomUUID();
    const p = this.p;
    return {
      id: jobId,
      source_id: id,
      expected_revision: revision,
      state: "queued",
      authorization_sealed: await seal(
        this.env.DATA_ENCRYPTION_KEY,
        JSON.stringify(p),
        JSON.stringify(["source-sync", id, jobId]),
      ),
      replacement_sealed: newURL
        ? await seal(
            this.env.DATA_ENCRYPTION_KEY,
            newURL,
            JSON.stringify(["source-sync-url", id, jobId]),
          )
        : null,
      replacement_headers_sealed:
        headers === undefined
          ? null
          : await seal(
              this.env.DATA_ENCRYPTION_KEY,
              JSON.stringify(headers),
              JSON.stringify(["source-sync-headers", id, jobId]),
            ),
      created_at: nowSeconds(),
      started_at: null,
      finished_at: null,
      error_code: null,
      lease_token: null,
      lease_until: null,
      attempts: 0,
    };
  }
  static async runSyncJob(
    env: Bindings,
    jobId: string,
    fetcher = new SourceFetcher(env),
    requestedByOwner = false,
  ) {
    const repo = sourceSyncStore(env),
      job = await repo.claim(jobId, requestedByOwner);
    if (!job) return false;
    try {
      await authStore(env).policy(env);
      if (job.attempts > 3)
        throw new AppError(
          "source_sync_interrupted",
          503,
          "同步多次中断，请重新同步。",
          true,
        );
      if (job.refresh_generation != null) {
        if (job.replacement_sealed || job.replacement_headers_sealed)
          throw new AppError("forbidden", 403, "周期任务不能更换上游配置。");
        const actor = await sourceRefreshStore(env).actor(
          job.source_id,
          job.refresh_generation,
        );
        await repo.validateJob(job);
        await executeSourceSync(
          new SourceContentService(env, actor, fetcher),
          job,
        );
        return true;
      }
      if (!job.authorization_sealed)
        throw new AppError(
          "source_sync_interrupted",
          503,
          "同步授权不可用。",
          true,
        );
      const p = JSON.parse(
        await unseal(
          env.DATA_ENCRYPTION_KEY,
          job.authorization_sealed,
          JSON.stringify(["source-sync", job.source_id, job.id]),
        ),
      ) as Principal;
      await repo.authorize(p, job);
      const replacement = job.replacement_sealed
        ? await unseal(
            env.DATA_ENCRYPTION_KEY,
            job.replacement_sealed,
            JSON.stringify(["source-sync-url", job.source_id, job.id]),
          )
        : undefined;
      const headers = job.replacement_headers_sealed
        ? sourceUpstreamHeadersSchema.parse(
            JSON.parse(
              await unseal(
                env.DATA_ENCRYPTION_KEY,
                job.replacement_headers_sealed,
                JSON.stringify(["source-sync-headers", job.source_id, job.id]),
              ),
            ),
          )
        : undefined;
      await executeSourceSync(
        new SourceContentService(env, p, fetcher),
        job,
        replacement,
        headers,
      );
      return true;
    } catch (error) {
      const normalized = usageConstraintError(error) ?? error;
      const safe =
        normalized instanceof AppError
          ? normalized
          : new AppError(
              "source_sync_failed",
              503,
              "同步未完成，请重试。",
              true,
            );
      await repo.failJob(
        job,
        safe instanceof UpstreamHttpError ? `source_http_${safe.upstreamStatus}` : safe.code,
        safe.status === 401 ||
          safe.status === 403 ||
          safe.status === 404 ||
          (safe.status === 409 && safe.code !== "usage_content_limit"),
        safe instanceof UpstreamHttpError && !job.replacement_sealed ? safe.retryUntil : undefined,
      );
      throw safe;
    }
  }
  static async runPendingSyncs(env: Bindings, limit = 10) {
    const repo = sourceSyncStore(env);
    for (const { id } of await repo.pending(limit))
      await SourceService.runSyncJob(env, id).catch(() => {});
  }
  async refresh(
    id: string,
    revision: number,
    newURL?: string,
    headers?: SourceUpstreamHeaders,
  ) {
    const source = await this.owned(id);
    if (source.kind !== "subscription_url")
      throw new AppError(
        "source_kind_mismatch",
        400,
        "手动来源请直接替换节点。",
      );
    if (source.revision !== revision || source.status !== "active")
      throw new AppError("revision_conflict", 409, "来源已改变或归档。");
    if (source.refresh_paused)
      throw new AppError("source_refresh_paused", 409, "请先恢复来源刷新。");
    const pending = source.remote?.sync;
    if (!newURL && pending && (pending.state === "queued" || pending.state === "running")) {
      // An explicit refresh can pick up a queued job. An active lease still owns its fetch.
      return SourceService.runSyncJob(this.env, pending.id, this.fetcher, true);
    }
    const job = await this.syncJob(id, revision, newURL, false, headers);
    await this.repo.enqueue(this.p, job);
    return SourceService.runSyncJob(this.env, job.id, this.fetcher);
  }
  async replace(id: string, revision: number, nodes: ManualNode[]) {
    const source = await this.owned(id);
    if (source.kind !== "manual")
      throw new AppError(
        "source_kind_mismatch",
        400,
        "URL 来源请刷新或更换订阅链接。",
      );
    const previous = await this.repo.snapshot(source.snapshot_id, id);
    if (!previous)
      throw new AppError("storage_unavailable", 503, "来源快照不可用。");
    const {nodes: stored, rules} = snapshotContent(
      await unseal(
        this.env.DATA_ENCRYPTION_KEY,
        previous.sealed_nodes,
        JSON.stringify(["source", id, previous.id]),
      ),
    );
    await this.repo.replace(
      this.p,
      id,
      revision,
      await this.snapshot(id, nodes, stored, source, rules),
      await this.repo.plan(
        this.p,
        id,
        await sourceIdentities(this.env.DATA_ENCRYPTION_KEY, this.p.id, nodes),
      ),
    );
  }
}

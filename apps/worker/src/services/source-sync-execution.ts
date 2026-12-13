import type { SourceActor } from "./source-actor.ts";
import type { SourceUpstreamHeaders } from "@palsproxy/contracts";
import type { SourceSyncJob } from "../repositories/source-sync.ts";
import {
  SourceContentService,
  headerNames,
  type StoredNode,
} from "./source-content.ts";
import { sourceIdentities } from "./source-identities.ts";
import { seal, unseal } from "../crypto/secrets.ts";
import { AppError } from "./errors.ts";

export async function executeSourceSync(
  content: SourceContentService<SourceActor>,
  job: SourceSyncJob,
  newURL?: string,
  replacementHeaders?: SourceUpstreamHeaders,
) {
  const id = job.source_id,
    revision = job.expected_revision;
  const source = await content.owned(id);
  const remote = await content.repo.remote(id);
  if (!remote)
    throw new AppError("storage_unavailable", 503, "来源配置不可用。");
  const oldURL = await unseal(
    content.env.DATA_ENCRYPTION_KEY,
    remote.sealed_url,
    JSON.stringify(["source-url", id]),
  );
  const url = newURL ?? oldURL,
    previousHeaders = await content.readHeaders(id, remote.sealed_headers),
    headers = replacementHeaders ?? previousHeaders;
  if (
    newURL &&
    new URL(newURL).origin !== new URL(oldURL).origin &&
    replacementHeaders === undefined &&
    Object.keys(previousHeaders).length
  )
    throw new AppError(
      "source_headers_origin_changed",
      400,
      "更换上游站点须明确清空或重新填写请求头。",
    );
  const previous = await content.repo.snapshot(source.snapshot_id, id);
  if (!previous)
    throw new AppError("storage_unavailable", 503, "来源快照不可用。");
  const stored = JSON.parse(
    await unseal(
      content.env.DATA_ENCRYPTION_KEY,
      previous.sealed_nodes,
      JSON.stringify(["source", id, previous.id]),
    ),
  ) as StoredNode[];
  const imported = await content.importURL(url, remote.input_format, headers),
    snapshot = await content.snapshot(id, imported.nodes, stored, imported);
  await content.repo.replace(
    content.p,
    id,
    revision,
    snapshot,
    await content.repo.plan(
      content.p,
      id,
      await sourceIdentities(
        content.env.DATA_ENCRYPTION_KEY,
        content.p.id,
        imported.nodes,
        url,
        headers.Authorization,
      ),
    ),
    {
      format: imported.format,
      usage: imported.usage,
      ...(replacementHeaders === undefined
        ? {}
        : {
            sealedHeaders: await content.sealHeaders(id, replacementHeaders),
            headerNames: headerNames(replacementHeaders),
          }),
      sealedUrl: newURL
        ? await seal(
            content.env.DATA_ENCRYPTION_KEY,
            newURL,
            JSON.stringify(["source-url", id]),
          )
        : undefined,
    },
    job,
  );
}

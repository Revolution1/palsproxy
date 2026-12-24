import { Buffer } from "node:buffer";
import {
  recommendationsURL,
  recommendationsSchema,
  recommendedDeployment,
  samePair,
} from "../../../../packages/contracts/src/recommendations.ts";
import {
  workerApproval,
  workerUpdateURL,
  updateName,
} from "../../../../packages/contracts/src/worker-update.ts";
import type { UpgradePlan } from "../../../../packages/contracts/src/site-upgrade.ts";

type Asset = { hash: string; size: number };
export type Update = {
  parts: FormData;
  index: { assets: Record<string, Asset>; config: object; metadata: object };
};

export async function approved(plan: UpgradePlan, automatic: boolean) {
  const read = async (url: string) => {
    const r = await fetch(url, {
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw Error();
    return r.json();
  };
  const [data, gate] = await Promise.all([
    read(recommendationsURL),
    read(workerUpdateURL),
  ]);
  const catalog = recommendationsSchema.parse(data);
  const target = recommendedDeployment(catalog);
  if (
    !plan.worker_sha256 ||
    !target ||
    (automatic &&
      !target.automatic_patch_from?.some((p) => samePair(p, plan.source))) ||
    !samePair(plan.target, target) ||
    target.deployment_commit !== plan.target.deployment_commit ||
    target.deployment_sha256 !== plan.target.deployment_sha256 ||
    workerApproval(catalog, plan.source, gate)?.sha256 !== plan.worker_sha256
  )
    throw Error("Unapproved upgrade");
}

export async function openUpdate(
  bytes: ArrayBuffer,
  plan: UpgradePlan,
): Promise<Update> {
  if (
    bytes.byteLength > 12 * 1024 ** 2 ||
    Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString(
      "hex",
    ) !== plan.worker_sha256
  )
    throw Error("Package integrity");
  const payload = await new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
  ).blob();
  if (payload.size > 25 * 1024 ** 2) throw Error();
  const boundary = (await payload.slice(0, 128).text())
    .split("\r\n")[0]
    .slice(2);
  if (!/^[a-z0-9-]{10,90}$/i.test(boundary)) throw Error();
  const parts = await new Response(payload, {
    headers: { "content-type": "multipart/form-data; boundary=" + boundary },
  }).formData();
  const index = JSON.parse(String(parts.get("index")));
  const { release } = index,
    t = plan.target;
  if (
    release.channel !== "stable" ||
    release.dirty !== false ||
    release.version !== t.panel.version ||
    release.commit !== t.panel.commit ||
    release.agent_commit !== t.agent.commit ||
    release.agent_version !== t.agent.version ||
    release.deployment_commit !== t.deployment_commit ||
    release.deployment_sha256 !== t.deployment_sha256 ||
    !parts.has("entry-supabase.js") ||
    !parts.has(index.assets["/release.json"].hash)
  )
    throw Error();
  return { index, parts };
}
export async function download(plan: UpgradePlan) {
  const response = await fetch(
    "https://github.com/Revolution1/palsproxy/releases/download/v" +
      plan.target.panel.version +
      "/" +
      updateName(plan.target),
    { signal: AbortSignal.timeout(60000) },
  );
  const size = Number(response.headers.get("content-length"));
  if (!response.ok || !size || size > 12 * 1024 ** 2) throw Error();
  return openUpdate(await response.arrayBuffer(), plan);
}

// A missing large asset means the site cannot use this small update. Never
// replace the manifest with a partial set or fetch an arbitrary fallback URL.
export async function upload(
  update: Update,
  api: <T>(path: string, body?: object | FormData, jwt?: string) => Promise<T>,
  bindings: object[],
) {
  const { index, parts } = update;
  const session = await api<{ jwt: string; buckets: string[][] }>(
    "/assets-upload-session",
    { manifest: index.assets },
  );
  if (
    !session.jwt ||
    session.buckets.length > 8 ||
    session.buckets.flat().some((hash) => !(parts.get(hash) instanceof Blob))
  )
    throw Error();
  let jwt = session.buckets.length ? undefined : session.jwt;
  for (const group of session.buckets) {
    const form = new FormData();
    for (const hash of group) {
      const f = parts.get(hash) as File;
      form.set(
        hash,
        new Blob([Buffer.from(await f.arrayBuffer()).toString("base64")], {
          type: f.type,
        }),
        hash,
      );
    }
    jwt = (
      await api<{ jwt?: string }>(
        "/assets/upload?base64=true",
        form,
        session.jwt,
      )
    ).jwt;
  }
  if (!jwt) throw Error();
  const body = new FormData();
  body.set(
    "metadata",
    JSON.stringify({
      ...index.metadata,
      main_module: "entry-supabase.js",
      bindings,
      assets: { jwt, config: index.config },
    }),
  );
  parts.forEach((value, key) => {
    if (value instanceof Blob && key !== "index" && !/^[a-f0-9]{32}$/.test(key))
      body.set(key, value, key);
  });
  return (await api<{ id: string }>("/versions?bindings_inherit=strict", body))
    .id;
}

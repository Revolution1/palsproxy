import { workerVersionSchema } from "../../../../packages/contracts/src/worker-update.ts";
import {
  upgradeReceiptSchema,
  type BuildEvent,
  type UpgradePlan,
} from "../../../../packages/contracts/src/site-upgrade.ts";
import { approved, download, upload } from "./package.ts";

export type Config = {
  ACCOUNT_ID: string;
  PANEL_NAME: string;
  PANEL_ORIGIN: string;
  DEPLOY_TOKEN: string;
  SITE_UPGRADE_TOKEN: string;
  PANEL: { fetch(request: Request): Promise<Response> };
};
export type Task = { id: string; plan: UpgradePlan };
type Binding = { name: string; type: string; text?: string };
type Deployment = {
  annotations?: { "workers/message"?: string };
  id: string;
  created_on: string;
  versions: { version_id: string; percentage: number }[];
};

export function operations(env: Config, job: Task) {
  const { plan, id } = job,
    { source, target } = plan;
  const origin = new URL(env.PANEL_ORIGIN);
  if (
    origin.protocol !== "https:" ||
    origin.origin !== env.PANEL_ORIGIN ||
    !/^[a-f0-9]{32}$/.test(env.ACCOUNT_ID) ||
    !/^[a-z0-9][a-z0-9-]*$/.test(env.PANEL_NAME) ||
    !/^[a-f0-9]{64}$/.test(env.SITE_UPGRADE_TOKEN) ||
    !env.DEPLOY_TOKEN
  )
    throw Error();
  const marker = "PalsProxy " + id;
  const script = "/scripts/" + env.PANEL_NAME;
  async function api<T>(
    path: string,
    body?: object | FormData,
    jwt?: string,
  ): Promise<T> {
    const form = body instanceof FormData;
    const res = await fetch(
      "https://api.cloudflare.com/client/v4/accounts/" +
        env.ACCOUNT_ID +
        "/workers" +
        (jwt ? "" : script) +
        path,
      {
        method: body ? "POST" : "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(45000),
        headers: {
          Authorization: "Bearer " + (jwt || env.DEPLOY_TOKEN),
          ...(!form && body ? { "Content-Type": "application/json" } : {}),
        },
        body: form ? body : body ? JSON.stringify(body) : undefined,
      },
    );
    if (!res.ok) throw Error();
    const data = (await res.json()) as { success: boolean; result: T };
    if (!data.success || !data.result) throw Error();
    return data.result;
  }
  async function traffic() {
    const { deployments } = await api<{ deployments: Deployment[] }>(
      "/deployments",
    );
    if (deployments.some((d) => !Number.isFinite(Date.parse(d.created_on))))
      throw Error();
    const [d, other] = deployments.sort(
      (a, b) => Date.parse(b.created_on) - Date.parse(a.created_on),
    );
    if (
      !d?.id ||
      (other && Date.parse(d.created_on) === Date.parse(other.created_on)) ||
      d.versions.length !== 1 ||
      d.versions[0].percentage !== 100
    )
      throw Error();
    return {
      deployment: d.id,
      owned: d.annotations?.["workers/message"] === marker,
      version: workerVersionSchema.parse(d.versions[0].version_id),
    };
  }
  async function panel(path: string, event?: BuildEvent) {
    const res = await env.PANEL.fetch(
      new Request(new URL(path, origin), {
        method: event ? "POST" : "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(12000),
        headers: event
          ? {
              Authorization: "Bearer " + env.SITE_UPGRADE_TOKEN,
              "Content-Type": "application/json",
            }
          : { "Cache-Control": "no-cache" },
        body: event ? JSON.stringify(event) : undefined,
      }),
    );
    if (!res.ok) throw Error();
    return res.json();
  }
  async function report(
    action: BuildEvent["action"],
    worker_version?: string,
    reason?: BuildEvent["reason"],
  ) {
    const data = await panel("/api/internal/site-upgrade", {
      id,
      build: id,
      tool_commit: source.tool_commit,
      action,
      worker_version,
      reason,
    });
    const receipt = upgradeReceiptSchema.parse(data.receipt);
    if (
      receipt.id !== id ||
      JSON.stringify(receipt.plan) !== JSON.stringify(plan) ||
      (worker_version && data.worker_version !== worker_version)
    )
      throw Error();
    return receipt;
  }
  async function probe(next: boolean) {
    const expected = next ? target : source;
    const [info, api, agent, status] = await Promise.all(
      [
        "/release.json",
        "/api/v1/capabilities",
        "/downloads/agent/release.json",
        "/api/v1/system/status",
      ].map((path) => panel(path)),
    );
    return (
      info.dirty === false &&
      info.channel === "stable" &&
      agent.channel === "stable" &&
      info.deployment_commit ===
        (next ? target.deployment_commit : source.tool_commit) &&
      info.deployment_sha256 === expected.deployment_sha256 &&
      info.version === expected.panel.version &&
      info.commit === expected.panel.commit &&
      info.agent_commit === expected.agent.commit &&
      info.agent_version === expected.agent.version &&
      api.release === expected.panel.version &&
      api.bundled_agent_version === expected.agent.version &&
      agent.version === expected.agent.version &&
      agent.commit === expected.agent.commit &&
      status.initialized === true
    );
  }
  async function stage() {
    const { bindings } = await api<{ bindings: Binding[] }>("/settings");
    const has = (key: string, type: string, value?: string) =>
      bindings.some(
        (b) =>
          b.name === key &&
          b.type === type &&
          (value === undefined || value === b.text),
      );
    if (
      !has("APP_ORIGIN", "plain_text", env.PANEL_ORIGIN) ||
      !has("BUNDLED_AGENT_VERSION", "plain_text", target.agent.version) ||
      !has("DATABASE_PROVIDER", "plain_text", "postgres") ||
      !has("SITE_UPDATER", "service") ||
      !has("ASSETS", "assets") ||
      !has("PP_VERSION", "version_metadata") ||
      !has("BACKGROUND_RUNNER", "durable_object_namespace") ||
      ![
        "DATA_ENCRYPTION_KEY",
        "SUPABASE_SECRET_KEY",
        "SITE_UPGRADE_TOKEN",
      ].every((k) => has(k, "secret_text")) ||
      bindings.some(
        (b) =>
          ![
            "plain_text",
            "json",
            "secret_text",
            "service",
            "durable_object_namespace",
            "assets",
            "version_metadata",
          ].includes(b.type),
      )
    )
      throw Error();
    const update = await download(plan);
    const version = workerVersionSchema.parse(
      await upload(
        update,
        api,
        bindings.map(({ name, type }) =>
          type === "assets" || type === "version_metadata"
            ? { name, type }
            : { name, type: "inherit", version_id: source.worker_version },
        ),
      ),
    );
    if (version === source.worker_version) throw Error();
    return version;
  }
  return {
    traffic,
    report,
    probe,
    stage,
    approve: (automatic: boolean) => approved(plan, automatic),
    deploy: (version_id: string) =>
      api("/deployments", {
        strategy: "percentage",
        annotations: { "workers/message": marker },
        versions: [{ version_id, percentage: 100 }],
      }),
  };
}

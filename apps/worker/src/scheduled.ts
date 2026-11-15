import type { ScheduledController } from "@cloudflare/workers-types";
import type { Bindings } from "./types.ts";
import { backgroundLane } from "./domain/background-schedule.ts";
import { runBackgroundTask } from "./services/background-tasks.ts";

/** No credentials or user inputs cross this internal capability boundary. */
export async function scheduled(
  controller: ScheduledController,
  env: Bindings,
) {
  const lane = backgroundLane(controller.cron, env);
  const mode =
    env.BACKGROUND_EXECUTION_MODE ??
    (env.BACKGROUND_RUNNER ? "durable" : "inline");
  if (mode === "inline") return runBackgroundTask(controller, env);
  if (mode !== "durable" || !env.BACKGROUND_RUNNER)
    throw new Error("Background runner is not configured");
  const stub = env.BACKGROUND_RUNNER.get(
    env.BACKGROUND_RUNNER.idFromName("background:" + lane),
  );
  const response = await stub.fetch(
    "https://palsproxy-background.internal/run",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
      }),
    },
  );
  if (response.status !== 204)
    throw new Error("Background task result is unconfirmed");
}

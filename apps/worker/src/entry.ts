import app from "./index.ts";
import { executionBindings } from "./runtime-bindings.ts";
import type { Bindings } from "./types.ts";
import type { DurableObjectState } from "@cloudflare/workers-types";
import { BackgroundTaskRunner as TaskRunner } from "./adapters/background-task-runner.ts";

export default {
  fetch(
    request: Request,
    env: Bindings,
    context: Parameters<typeof app.fetch>[2],
  ) {
    return app.fetch(request, executionBindings(env), context);
  },
  scheduled(controller: Parameters<typeof app.scheduled>[0], env: Bindings) {
    return app.scheduled(controller, executionBindings(env));
  },
};

export class BackgroundTaskRunner extends TaskRunner {
  constructor(state: DurableObjectState, env: Bindings) {
    super(state, executionBindings(env));
  }
}

export { DatabaseBudget } from "./adapters/database-budget.ts";

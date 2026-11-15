import { agentControlSnapshotSchema } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { AgentConfigService } from "./agent-configs.ts";
import { readAgentTaskHints } from "../repositories/agent-task-hints-store.ts";
import { digest } from "./setup.ts";
export class AgentControlSnapshotService {
  private env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async read(authorization: string | undefined) {
    const configuration = await new AgentConfigService(this.env).read(
      authorization,
    );
    // Configuration authenticates and rate-limits; recheck machine identity in the
    // final hint query. Hints never authorize task execution or receipt.
    const tasks = await readAgentTaskHints(
      this.env,
      await digest(authorization!.slice(7)),
      configuration.machine_id,
    );
    return agentControlSnapshotSchema.parse({ configuration, tasks });
  }
}

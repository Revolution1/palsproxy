import type { Bindings } from "../types.ts";
import { AgentConfigRepository } from "./agent-configs.ts";
import { AgentAudienceRepository } from "./agent-audience.ts";
import { ManagedSourceAudienceRepository } from "./managed-source-audience.ts";
import { PgAgentConfigs } from "./postgres/agent-configs.ts";
import { PgAgentAudience } from "./postgres/agent-audience.ts";
import { heartbeatStore } from "./heartbeat-store.ts";
import { authStore } from "./identity.ts";
export function agentConfigStores(env: Bindings) {
  if (env.DATABASE_PROVIDER !== "postgres")
    return {
      repo: new AgentConfigRepository(env.DB),
      audience: new ManagedSourceAudienceRepository(env.DB),
      publication: new AgentAudienceRepository(env.DB),
    };
  const config = new PgAgentConfigs(env),
    identity = heartbeatStore(env),
    auth = authStore(env),
    audience = new PgAgentAudience(env);
  return {
    repo: {
      snapshot: config.snapshot.bind(config),
      machineIdentity: identity.machineIdentity.bind(identity),
      limit: auth.limit.bind(auth),
    },
    audience,
    publication: audience,
  };
}

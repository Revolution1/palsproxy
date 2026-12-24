import type { RenderNode } from "@palsproxy/subscriptions/render";
import type { RecipePlan, RecipeParameters } from "@palsproxy/contracts";
import type { DurableObjectNamespace } from "@cloudflare/workers-types";
import type { Database } from "./database/port.ts";
export type Bindings = {
  ASSETS?: { fetch(request: Request): Promise<Response> };
  PP_VERSION?: { timestamp: string; id?: string };
  SITE_UPGRADE_HOOK?: string;
  SITE_UPGRADE_TOKEN?: string;
  AGENT_NOTIFICATIONS_ENABLED?: string;
  AGENT_ROLLOUT_ENABLED?: string;
  BUNDLED_AGENT_VERSION?: string;
  DATABASE_PROVIDER?: string;
  SUPABASE_URL?: string;
  SUPABASE_SECRET_KEY?: string;
  SUPABASE_IDENTITY_FUNCTION?: string;
  PG_IDENTITY_RPC?: import("./adapters/supabase-identity.ts").SupabaseIdentity;
  POSTGRES_OPTIONS_JSON?: string;
  POSTGRES_FEATURE_SET?: string;
  PG?: import("./database/postgres.ts").PostgresDatabase;
  DATABASE_WRITE_BUDGET_MODE?: string;
  DATABASE_LIMITS_JSON?: string;
  DATABASE_BUDGET?: DurableObjectNamespace;
 DEPLOYMENT_RESOURCE_PROFILE?:string;
  BACKGROUND_EXECUTION_MODE?: string;
  BACKGROUND_CRONS_JSON?: string;
  REFRESH_EGRESS?: DurableObjectNamespace;
  BACKGROUND_RUNNER?: DurableObjectNamespace;
 SITE_DNS_ENABLED?:string;
 SITE_DNS_CERTIFICATES_ENABLED?:string;
 SITE_DNS_INSTANCE_ID?:string;
 SITE_DNS_ZONE_ID?:string;
 SITE_DNS_ZONE_NAME?:string;
 SITE_DNS_TEMPLATE?:string;
 SITE_DNS_TOKEN?:string;
  CERTIFICATE_ISSUER_ENVIRONMENT?: string;
  CERTIFICATE_ISSUER_ACCOUNT_JWK?: string;
  CERTIFICATE_ISSUER_TRUST_ROOTS_PEM?: string;
  CERTIFICATE_ISSUER_ID?: string;
  CERTIFICATE_ISSUER_ACCOUNT_URL?: string;
  CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256?: string;
  SCRIPT_EXECUTION_ENABLED?: string;
  RECIPE_RUNNER?: (
    source: string,
    nodes: readonly RenderNode[],
    params?: RecipeParameters,
  ) => Promise<RecipePlan>;
  DISTRIBUTION_IP_MODE?: string;
  DATA_ENCRYPTION_KEY?: string;
  DB?: Database;
  SETUP_SECRET?: string;
  AUTH_GITHUB_ENABLED?: string;
  AUTH_EMAIL_PASSWORD_ENABLED?: string;
  AUTH_CONFIG_REVISION?: string;
  APP_ORIGIN?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
};
export type AppEnv = { Bindings: Bindings; Variables: { requestId: string; usageCounted?: boolean } };

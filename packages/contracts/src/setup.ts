import {availableUpdateSchema,siteUpgradeSchema,releasePolicySchema,patchPolicySchema} from "./site-upgrade.ts";
import { releaseVersionSchema } from "./release.ts";
import project from "../../../package.json" with { type: "json" };
import { subscriptionTargetSchema } from "./subscriptions.ts";
import {rolloutStatusSchema,siteRolloutSchema} from "./release.ts";
import { diagnosticPageSchema, diagnosticAckSchema } from "./agent-diagnostics.ts";
import {agentExchangeResponseSchema} from './agent-exchange.ts';
import {agentControlSnapshotSchema} from './agent-control-snapshot.ts';
import{agentCapacitySchema}from"./agent-capacity.ts";
import {sourceProtocolNames,sourceProtocolSchema} from "./protocols.ts";
import {recipePlanSchema,recipeContextSchema} from "./recipe.ts";
import {recipeTemplateSchema,recipeDraftTemplateSchema} from "./recipe-template.ts";
import {certificateRenewalResponseSchema} from "./certificate-tasks.ts";
import {certificateWorkflowResponseSchema} from "./certificate-tasks.ts";
import {certificateOrderOperations,certificateOrderRecordSchema} from "./certificate-orders.ts";
import {certificateProgressSchema,certificateDeploymentSchema,agentCertificateReceivedSchema,agentCertificateReceivedAckSchema,agentIssuedCertificateSchema,latestCertificateTaskSchema,certificateTaskSchema,agentCertificateTasksSchema,certificateCSRAckSchema,certificateTaskOperations} from "./certificate-tasks.ts";
import {dnsMutationOperations,dnsMutationPreviewSchema} from "./dns-mutations.ts";
import {dnsBindingOperations,nodeDNSBindingSchema} from "./dns-bindings.ts";
import {dnsOperations,dnsOperationSchema,latestDNSOperationSchema} from "./dns-operations.ts";
import {nodeDNSPreviewSchema,nodeDNSPreviewOperations} from "./node-dns-preview.ts";
import {dnsConnectionOperations,dnsConnectionSchema,dnsConnectionsSchema,dnsConnectionCreatedSchema} from "./dns-connections.ts";
import {nodeDNSExpectationSchema} from "./node-dns.ts";
import {nodeDNSObservationSchema} from "./node-dns.ts";
import {nodeHealthSchema} from "./node-health.ts";
import {machineFleetSchema} from "./machine-fleet.ts";
import {trafficSchema,machineUsageSummarySchema} from "./machine-usage.ts";
import {recipeDeletionSchema,recipeVersionDeletedSchema} from "./recipe-lifecycle.ts";
import {routingRulesSchema} from "./routing-rules.ts";
import {builtinRecipeSchema,builtinRecipesSchema} from "./recipe-builtins.ts";
import {recipeSharingSchema,recipeSharesSchema,recipeShareContentSchema} from "./recipe-sharing.ts";
import {resourceHistorySchema} from "./resource-history.ts";
import {recipePreviewSchema, configurationPreviewSchema} from "./recipe-preview.ts";
import {recipeOperations,recipeVersionsSchema,recipeDependenciesSchema,recipeApplicationPreviewSchema,recipesResponseSchema,recipeVersionSchema,recipeVersionContentSchema} from "./recipe-upload.ts";
import { nodeDNSCheckSchema } from "./node-dns.ts";
import { machineCertificatesSchema } from "./machine-certificates.ts";
import { presenceHistorySchema } from "./presence-history.ts";
import { machineTrafficSchema } from "./machine-traffic.ts";
import { machinePresenceSchema } from "./machine-presence.ts";
import { machineUsageSchema } from "./machine-usage.ts";
import { nodeArchiveImpactSchema, nodeDetailSchema, agentConfigurationSchema, nodeCreatedSchema, nodeUpdatedSchema, nodesResponseSchema } from "./node-configs.ts";
import { agentUsageAcknowledgementSchema } from "./agent-usage.ts";
import {
  distributionOperations,
  distributionResponseSchemas,
} from "./distribution.ts";
import { sourceBodyBytes, sourceOperations, sourceResponseSchemas } from "./sources.ts";
import {sourceNodeOperations,sourceNodeResponses} from './source-nodes.ts';
import {sourceHistoryOperations,sourceHistoryResponseSchema} from './source-history.ts';
import {sourceSharingOperations,sourceSharingResponses} from './source-sharing.ts';
import {
  subscriptionOperations,
  subscriptionResponseSchemas,
  incompatibleNodesSchema,
} from "./subscriptions.ts";
import { z } from "zod";
import { fieldIssueSchema } from "./validation.ts";
import { machineDeleteImpactSchema, machineEnrollmentIssuedSchema, machineEnrollmentResponseSchema, machineSchema, machinesResponseSchema } from "./machines.ts";
import { authMethodsSchema, sessionResponseSchema, authOperations, authResponseSchemas } from "./auth.ts";
import { circleOperations, circleResponseSchemas } from "./circle.ts";
export const apiRelease = project.version;
export type ResponseSchema<T> = z.ZodType<T>;
export const setupSchema = z
  .object({
    siteName: z.string().trim().min(1).max(80),
    ownerName: z.string().trim().min(1).max(80),
    ownerEmail: z
      .string()
      .trim()
      .pipe(z.email().max(254))
      .transform((value) => value.toLowerCase()),
  })
  .strict();
export type SetupInput = z.infer<typeof setupSchema>;
export const systemStatusSchema = z
  .object({
    initialized: z.boolean(),
    site_name: z.string().nullable(),
    description: z.string().default(""),
    help_url: z.string().default(""),
    default_language: z.enum(["zh-CN", "en"]).default("zh-CN"),
    timezone: z.string().default("Asia/Shanghai"),
    authentication: z.literal("available"),
    setup_available: z.boolean(),
  })
  .strict();
export const bootstrapSchema = z.object({
  status: systemStatusSchema,
  methods: authMethodsSchema.nullable(),
  session: sessionResponseSchema.shape.session,
}).strict();
export type SystemStatus = z.infer<typeof systemStatusSchema>;
export const setupResponseSchema = z
  .object({ initialized: z.literal(true), replayed: z.boolean() })
  .strict();
export type SetupResponse = z.infer<typeof setupResponseSchema>;
export const apiErrorSchema = z
  .object({
    error: z
      .object({
        code: z.string(),
        message: z.string(),
        retryable: z.boolean(),
        next_action: z.string(),
        fields: z.array(fieldIssueSchema).max(50).optional(),
        incompatible: incompatibleNodesSchema.optional(),
        upstream_status: z.number().int().min(100).max(599).optional(),
      })
      .strict(),
    request_id: z.string(),
  })
  .strict();
export const healthSchema = z
  .object({
    service: z.literal("palsproxy"),
    status: z.literal("ok"),
    apiVersion: z.literal("v1"),
  })
  .strict();
export const implementedOperations = [
 {id:"getAgentCapacity",method:"GET",path:"/api/v1/machines/capacity",authentication:"session_or_key"},
 ...certificateTaskOperations, ...certificateOrderOperations,
 ...recipeOperations,
  {id:"reportAgentPresence",method:"POST",path:"/api/v1/agent/presence",authentication:"machine"},
  {id:"reportAgentUsage",method:"POST",path:"/api/v1/agent/usage",authentication:"machine"},
  {id:"getAgentControlSnapshot",method:"GET",path:"/api/v1/agent/control-snapshot",authentication:"machine"},
  {id:"getAgentConfiguration",method:"GET",path:"/api/v1/agent/configuration",authentication:"machine"},
  {id:"calibrateMachineTraffic",method:"PUT",path:"/api/v1/machines/{id}/traffic-calibration",authentication:"session_or_key"},
  {id:"updateMachineRecord",method:"PUT",path:"/api/v1/machines/{id}/record",authentication:"session_or_key"},
  {id:"getMachineDeleteImpact",method:"GET",path:"/api/v1/machines/{id}/delete-impact",authentication:"session_or_key"},
  {id:"resetMachinePairing",method:"POST",path:"/api/v1/machines/{id}/reset-pairing",authentication:"session_or_key"},
  {id:"deleteMachine",method:"POST",path:"/api/v1/machines/{id}/delete",authentication:"session_or_key"},
  {id:"revokeMachine",method:"POST",path:"/api/v1/machines/{id}/revoke",authentication:"session_or_key"},
  {id:"issueMachineEnrollment",method:"POST",path:"/api/v1/machines/{id}/enrollment",authentication:"session_or_key"},
  {id:"updateNode",method:"PUT",path:"/api/v1/machines/{id}/nodes/{nodeId}",authentication:"session_or_key"},
  {id:"setNodeState",method:"PUT",path:"/api/v1/machines/{id}/nodes/{nodeId}/state",authentication:"session_or_key"},
  {id:"getNode",method:"GET",path:"/api/v1/machines/{id}/nodes/{nodeId}",authentication:"session_or_key"},
  {id:"getNodeArchiveImpact",method:"GET",path:"/api/v1/machines/{id}/nodes/{nodeId}/archive-impact",authentication:"session_or_key"},
  {id:"archiveNode",method:"POST",path:"/api/v1/machines/{id}/nodes/{nodeId}/archive",authentication:"session_or_key"},
  {id:"getMachinePresence",method:"GET",path:"/api/v1/machines/{id}/presence",authentication:"session_or_key"},
  {id:"getMachineTraffic",method:"GET",path:"/api/v1/machines/{id}/traffic",authentication:"session_or_key"},
  {id:"getResourceHistory",method:"GET",path:"/api/v1/machines/{id}/resources/history",authentication:"session_or_key"},
  {id:"getPresenceHistory",method:"GET",path:"/api/v1/machines/{id}/presence/history",authentication:"session_or_key"},
  {id:"getMachineCertificates",method:"GET",path:"/api/v1/machines/{id}/certificates",authentication:"session_or_key"},
  {id:"checkNodeDNS",method:"POST",path:"/api/v1/machines/{id}/nodes/{nodeId}/dns-check",authentication:"session_or_key"},
  {id:"getTraffic",method:"GET",path:"/api/v1/traffic",authentication:"session_or_key"},
  {id:"getMachineUsageSummary",method:"GET",path:"/api/v1/machines/{id}/usage-summary",authentication:"session_or_key"},
  {id:"getMachineUsage",method:"GET",path:"/api/v1/machines/{id}/usage",authentication:"session_or_key"},
  {id:"listNodes",method:"GET",path:"/api/v1/machines/{id}/nodes",authentication:"session_or_key"},
  {id:"createNode",method:"POST",path:"/api/v1/machines/{id}/nodes",authentication:"session_or_key"},
  {id:"createMachine",method:"POST",path:"/api/v1/machines",authentication:"session_or_key"},
  ...dnsConnectionOperations,
  ...nodeDNSPreviewOperations,
  ...dnsBindingOperations,
  ...dnsOperations,
  ...dnsMutationOperations,
  {id:"getNodeDNSExpectation",method:"GET",path:"/api/v1/machines/{id}/nodes/{nodeId}/dns-expectation",authentication:"session_or_key"},
  {id:"setNodeDNSExpectation",method:"PUT",path:"/api/v1/machines/{id}/nodes/{nodeId}/dns-expectation",authentication:"session_or_key"},
  {id:"getNodeDNSObservation",method:"GET",path:"/api/v1/machines/{id}/nodes/{nodeId}/dns-check",authentication:"session_or_key"},
  {id:"getNodeHealth",method:"GET",path:"/api/v1/machines/{id}/nodes/{nodeId}/health",authentication:"session_or_key"},
  {id:"getMachineFleet",method:"GET",path:"/api/v1/machines/summary",authentication:"session_or_key"},
  {id:"listMachines",method:"GET",path:"/api/v1/machines",authentication:"session_or_key"},
  {id:"getMachine",method:"GET",path:"/api/v1/machines/{id}",authentication:"session_or_key"},
  {id:"updateMachine",method:"PUT",path:"/api/v1/machines/{id}",authentication:"session_or_key"},
  {id:"enrollMachine",method:"POST",path:"/api/v1/agent/enroll",authentication:"machine_enrollment"},
  {id:"startUpstreamBuild",method:"POST",path:"/api/v1/admin/site-upgrade/upstream",authentication:"session_or_key"},
  {id:"getAvailableUpdate",method:"GET",path:"/api/v1/admin/site-upgrade/available",authentication:"session_or_key"},
  {id:"getSiteUpgrade",method:"GET",path:"/api/v1/admin/site-upgrade",authentication:"session_or_key"},
  {id:"setReleasePolicy",method:"PUT",path:"/api/v1/admin/site-upgrade/channel",authentication:"session_or_key"},
  {id:"setAutomaticPatches",method:"PUT",path:"/api/v1/admin/site-upgrade/patches",authentication:"session_or_key"},
  {id:"startSiteUpgrade",method:"POST",path:"/api/v1/admin/site-upgrade",authentication:"session_or_key"},
  {id:"getSiteAgentRollout",method:"GET",path:"/api/v1/admin/agent-rollout",authentication:"session_or_key"},
  {id:"resumeAgentRollout",method:"POST",path:"/api/v1/admin/agent-rollout/resume",authentication:"session_or_key"},
  {id:"getAgentRollout",method:"GET",path:"/api/v1/machines/{id}/rollout",authentication:"session_or_key"},
  {id:"queryAgentDiagnostics",method:"POST",path:"/api/v1/machines/{id}/diagnostics",authentication:"session_or_key"},
  {id:"connectAgentNotifications",method:"GET",path:"/api/v1/agent/notifications",authentication:"machine"},
  {id:"answerAgentDiagnostics",method:"POST",path:"/api/v1/agent/diagnostics",authentication:"machine"},
  {id:"exchangeAgentControl",method:"POST",path:"/api/v1/agent/exchange",authentication:"machine"},
  {id:"reportAgentTelemetry",method:"POST",path:"/api/v1/agent/telemetry",authentication:"machine"},
  {id:"reportMachineHeartbeat",method:"POST",path:"/api/v1/agent/heartbeat",authentication:"machine"},
  ...authOperations,
  { id: "getBootstrap", method: "GET", path: "/api/v1/auth/bootstrap", authentication: "optional_session" },
  ...circleOperations,
  ...sourceOperations,
  ...sourceNodeOperations,
  ...sourceHistoryOperations,
  ...sourceSharingOperations,
  ...subscriptionOperations,
  ...distributionOperations,
  {
    id: "getHealth",
    method: "GET",
    path: "/api/health",
    authentication: "none",
  },
  {
    id: "getCapabilities",
    method: "GET",
    path: "/api/v1/capabilities",
    authentication: "none",
  },
  {
    id: "getOpenApi",
    method: "GET",
    path: "/api/v1/openapi.json",
    authentication: "none",
  },
  {
    id: "getSystemStatus",
    method: "GET",
    path: "/api/v1/system/status",
    authentication: "none",
  },
  {
    id: "initializeInstance",
    method: "POST",
    path: "/api/v1/setup",
    authentication: "deployment_setup_secret",
  },
] as const;

export const capabilitiesSchema = z
  .object({
    api_version: z.literal("v1"),
    schema_version: z.literal(1),
    release: releaseVersionSchema,
    bundled_agent_version: releaseVersionSchema.nullable().optional(),
    uploaded_at: z.iso.datetime({ offset: true }).optional(),
    operations: z.array(
      z
        .object({
          id: z.string(),
        method: z.enum(["GET", "POST", "PATCH", "PUT", "DELETE"]),
          path: z.string(),
          authentication: z.enum([
            "none",
            "deployment_setup_secret",
            "optional_session",
            "deployment_setup_secret_body",
            "session",
            "oauth_transaction",
            "session_or_key",
            "subscription_link",
            "machine",
            "machine_enrollment",
          ]),
        })
        .strict(),
    ),
    source_inputs: z
      .object({
        kinds: z.tuple([z.literal("manual"), z.literal("subscription_url")]),
        protocols: z.array(sourceProtocolSchema).length(sourceProtocolNames.length).refine(values=>values.every((value,index)=>value===sourceProtocolNames[index])),
        shadowsocks_plugins: z.tuple([z.literal("obfs"), z.literal("v2ray-plugin"), z.literal("shadow-tls"), z.literal("restls")]),
        max_nodes_per_source: z.literal(100),
      })
      .strict(),
    client_targets: z.array(subscriptionTargetSchema),
    script_sdk_versions: z.array(z.literal("1")),
    authentication: z
      .object({ sessions: z.literal(true), api_keys: z.boolean() })
      .strict(),
    size_limits: z
      .object({
        setup_body_bytes: z.literal(4096),
        source_body_bytes: z.literal(sourceBodyBytes),
      })
      .strict(),
  })
  .strict();
export type Capabilities = z.infer<typeof capabilitiesSchema>;
// Only the OpenAPI build needs JSON Schema. Runtime validation uses the Zod schemas.
export const createResponseJsonSchemas = () => ({
  RecipePlan:z.toJSONSchema(recipePlanSchema),
  RecipeContext:z.toJSONSchema(recipeContextSchema),
  RecipeTemplate:z.toJSONSchema(recipeTemplateSchema),
  RecipeDraftTemplate:z.toJSONSchema(recipeDraftTemplateSchema),
 CertificateRenewalResponse:z.toJSONSchema(certificateRenewalResponseSchema),CertificateWorkflowResponse:z.toJSONSchema(certificateWorkflowResponseSchema),CertificateProgress:z.toJSONSchema(certificateProgressSchema),CertificateDeployment:z.toJSONSchema(certificateDeploymentSchema),CertificateOrder:z.toJSONSchema(certificateOrderRecordSchema), LatestCertificateTask:z.toJSONSchema(latestCertificateTaskSchema),CertificateTask:z.toJSONSchema(certificateTaskSchema),AgentCertificateReceived:z.toJSONSchema(agentCertificateReceivedSchema),AgentCertificateReceivedAck:z.toJSONSchema(agentCertificateReceivedAckSchema),AgentIssuedCertificate:z.toJSONSchema(agentIssuedCertificateSchema),AgentCertificateTasks:z.toJSONSchema(agentCertificateTasksSchema),CertificateCSRAck:z.toJSONSchema(certificateCSRAckSchema),
  AgentUsageAcknowledgement:z.toJSONSchema(agentUsageAcknowledgementSchema),
  NodeUpdated:z.toJSONSchema(nodeUpdatedSchema),
  MachinePresence:z.toJSONSchema(machinePresenceSchema),
  MachineTraffic:z.toJSONSchema(machineTrafficSchema),
  PresenceHistory:z.toJSONSchema(presenceHistorySchema),
  ResourceHistory:z.toJSONSchema(resourceHistorySchema),
  MachineCertificates:z.toJSONSchema(machineCertificatesSchema),
  RecipePreview:z.toJSONSchema(recipePreviewSchema),
  ConfigurationPreview:z.toJSONSchema(configurationPreviewSchema),
  RoutingRules:z.toJSONSchema(routingRulesSchema),
  BuiltinRecipe:z.toJSONSchema(builtinRecipeSchema),BuiltinRecipes:z.toJSONSchema(builtinRecipesSchema),
  RecipeVersionDeleted:z.toJSONSchema(recipeVersionDeletedSchema),
  RecipeDeletion:z.toJSONSchema(recipeDeletionSchema),
  RecipeSharing:z.toJSONSchema(recipeSharingSchema),RecipeShares:z.toJSONSchema(recipeSharesSchema),RecipeShareContent:z.toJSONSchema(recipeShareContentSchema),
  RecipeApplicationPreview:z.toJSONSchema(recipeApplicationPreviewSchema),
  RecipeVersions:z.toJSONSchema(recipeVersionsSchema),RecipeDependencies:z.toJSONSchema(recipeDependenciesSchema),
  Recipes:z.toJSONSchema(recipesResponseSchema),RecipeVersion:z.toJSONSchema(recipeVersionSchema),RecipeVersionContent:z.toJSONSchema(recipeVersionContentSchema),
  NodeDNSCheck:z.toJSONSchema(nodeDNSCheckSchema),
  NodeDNSBinding:z.toJSONSchema(nodeDNSBindingSchema),
  DNSOperation:z.toJSONSchema(dnsOperationSchema),
  LatestDNSOperation:z.toJSONSchema(latestDNSOperationSchema),
  DNSMutationPreview:z.toJSONSchema(dnsMutationPreviewSchema),
  NodeDNSPreview:z.toJSONSchema(nodeDNSPreviewSchema),
  DNSConnection:z.toJSONSchema(dnsConnectionSchema),
  DNSConnections:z.toJSONSchema(dnsConnectionsSchema),
  DNSConnectionCreated:z.toJSONSchema(dnsConnectionCreatedSchema),
  NodeDNSExpectation:z.toJSONSchema(nodeDNSExpectationSchema),
  NodeDNSObservation:z.toJSONSchema(nodeDNSObservationSchema),
  NodeHealth:z.toJSONSchema(nodeHealthSchema),
  MachineFleet:z.toJSONSchema(machineFleetSchema),
  Traffic:z.toJSONSchema(trafficSchema),
  MachineUsageSummary:z.toJSONSchema(machineUsageSummarySchema),
  MachineUsage:z.toJSONSchema(machineUsageSchema),
  NodeDetail:z.toJSONSchema(nodeDetailSchema),
  NodeArchiveImpact:z.toJSONSchema(nodeArchiveImpactSchema),
  Nodes:z.toJSONSchema(nodesResponseSchema),
  NodeCreated:z.toJSONSchema(nodeCreatedSchema),
  AvailableUpdate: z.toJSONSchema(availableUpdateSchema),
  SiteUpgrade: z.toJSONSchema(siteUpgradeSchema),
  ReleasePolicy: z.toJSONSchema(releasePolicySchema),
  PatchPolicy: z.toJSONSchema(patchPolicySchema),
  SiteAgentRollout: z.toJSONSchema(siteRolloutSchema),
  AgentRollout: z.toJSONSchema(rolloutStatusSchema),
  AgentDiagnosticPage: z.toJSONSchema(diagnosticPageSchema),
  AgentDiagnosticAck: z.toJSONSchema(diagnosticAckSchema),
  AgentExchange: z.toJSONSchema(agentExchangeResponseSchema),
  AgentControlSnapshot: z.toJSONSchema(agentControlSnapshotSchema),
  AgentConfiguration: z.toJSONSchema(agentConfigurationSchema),
  MachineEnrollmentIssued: z.toJSONSchema(machineEnrollmentIssuedSchema),
  MachineDeleteImpact: z.toJSONSchema(machineDeleteImpactSchema),
  Machine: z.toJSONSchema(machineSchema),
  Machines: z.toJSONSchema(machinesResponseSchema),
 AgentCapacity:z.toJSONSchema(agentCapacitySchema),
  MachineEnrollment: z.toJSONSchema(machineEnrollmentResponseSchema),
  MachineHeartbeatAck: z.toJSONSchema(z.object({accepted:z.boolean()}).strict()),
  ...Object.fromEntries(
    Object.entries({
      ...authResponseSchemas,
      ...circleResponseSchemas,
      ...sourceResponseSchemas,
      ...sourceNodeResponses,
      ...sourceSharingResponses,
      SourceHistory:sourceHistoryResponseSchema,
      ...subscriptionResponseSchemas,
      ...distributionResponseSchemas,
    }).map(([k, v]) => [k, z.toJSONSchema(v)]),
  ),
  Bootstrap: z.toJSONSchema(bootstrapSchema),
  SystemStatus: z.toJSONSchema(systemStatusSchema),
  SetupResponse: z.toJSONSchema(setupResponseSchema),
  ApiError: z.toJSONSchema(apiErrorSchema),
  Health: z.toJSONSchema(healthSchema),
  Capabilities: z.toJSONSchema(capabilitiesSchema),
});

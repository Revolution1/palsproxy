import { z } from "zod";
import { certificateEnvironmentSchema } from "./certificate-orders.ts";
import { certificateRequestIntentSchema } from "./certificate-requests.ts";
export const certificateTaskCreateSchema = z
  .object({
    request_id: certificateRequestIntentSchema.shape.request_id,
    node_revision: certificateRequestIntentSchema.shape.node_revision,
    connection_id: certificateRequestIntentSchema.shape.request_id,
    connection_revision: certificateRequestIntentSchema.shape.node_revision,
    environment: certificateEnvironmentSchema,
  })
  .strict();
export const certificateTaskSchema = certificateRequestIntentSchema
  .extend({
    connection_id: z.uuid(),
    connection_revision: z.number().int().positive(),
    environment: certificateEnvironmentSchema,
    state: z.enum(["awaiting_csr", "csr_ready", "cancelled"]),
    revision: z.number().int().positive(),
    csr_sha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable(),
    created_at: z.number().int(),
    expires_at: z.number().int(),
    updated_at: z.number().int(),
    authorization_current: z.boolean(),
  })
  .strict();

export const agentCertificateTasksSchema = z
  .object({
    machine_id: z.uuid(),
    items: z.array(certificateRequestIntentSchema).max(100),
  })
  .strict()
  .refine(
    (v) =>
      v.items.every((i) => i.machine_id === v.machine_id) &&
      new Set(v.items.map((i) => i.request_id)).size === v.items.length &&
      new Set(v.items.map((i) => i.node_id)).size === v.items.length,
  );
export const certificateCSRAckSchema = z
  .object({
    request_id: z.uuid(),
    state: z.literal("csr_ready"),
    csr_sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export const certificateTaskOperations = [
 {id:"getCertificateRenewal",method:"GET",path:"/api/v1/machines/{id}/nodes/{nodeId}/certificate-renewal",authentication:"session_or_key"},
 {id:"configureCertificateRenewal",method:"PUT",path:"/api/v1/machines/{id}/nodes/{nodeId}/certificate-renewal",authentication:"session_or_key"},
 {id:"cancelCertificateWorkflow",method:"POST",path:"/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks/{taskId}/workflow/cancel",authentication:"session_or_key"},
 {id:"startAutomaticCertificate",method:"POST",path:"/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks/automatic",authentication:"session_or_key"},
 {id:"getCertificateWorkflow",method:"GET",path:"/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks/{taskId}/workflow",authentication:"session_or_key"},
 {id:"resumeCertificateWorkflow",method:"POST",path:"/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks/{taskId}/workflow/resume",authentication:"session_or_key"},
  {
    id: "getCertificateProgress",
    method: "GET",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks/{taskId}/progress",
    authentication: "session_or_key",
  },
  {
    id: "getCertificateDeployment",
    method: "GET",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks/{taskId}/deployment",
    authentication: "session_or_key",
  },
  {
    id: "selectCertificateDeployment",
    method: "POST",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks/{taskId}/deployment",
    authentication: "session_or_key",
  },
  {
    id: "ackAgentCertificateReceived",
    method: "POST",
    path: "/api/v1/agent/issued-certificates/{taskId}/received",
    authentication: "machine",
  },
  {
    id: "getAgentIssuedCertificates",
    method: "GET",
    path: "/api/v1/agent/issued-certificates",
    authentication: "machine",
  },
  {
    id: "getAgentIssuedCertificate",
    method: "GET",
    path: "/api/v1/agent/issued-certificates/{taskId}",
    authentication: "machine",
  },
  {
    id: "getLatestCertificateTask",
    method: "GET",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks",
    authentication: "session_or_key",
  },
  {
    id: "createCertificateTask",
    method: "POST",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks",
    authentication: "session_or_key",
  },
  {
    id: "getCertificateTask",
    method: "GET",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks/{taskId}",
    authentication: "session_or_key",
  },
  {
    id: "cancelCertificateTask",
    method: "POST",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks/{taskId}/cancel",
    authentication: "session_or_key",
  },
  {
    id: "getAgentCertificateTasks",
    method: "GET",
    path: "/api/v1/agent/certificate-tasks",
    authentication: "machine",
  },
  {
    id: "submitAgentCertificateCSR",
    method: "POST",
    path: "/api/v1/agent/certificate-requests",
    authentication: "machine",
  },
] as const;
export const certificateTaskScopes = {getCertificateRenewal:"machines:read",configureCertificateRenewal:"machines:write",cancelCertificateWorkflow:"machines:write",startAutomaticCertificate:"machines:write",getCertificateWorkflow:"machines:read",resumeCertificateWorkflow:"machines:write",
  getCertificateProgress: "machines:read",
  getCertificateDeployment: "machines:read",
  selectCertificateDeployment: "machines:write",
  getLatestCertificateTask: "machines:read",
  createCertificateTask: "machines:write",
  getCertificateTask: "machines:read",
  cancelCertificateTask: "machines:write",
} as const;
export const certificateTaskResponses = {getCertificateRenewal:"CertificateRenewalResponse",configureCertificateRenewal:"CertificateRenewalResponse",cancelCertificateWorkflow:"CertificateWorkflowResponse",startAutomaticCertificate:"CertificateWorkflowResponse",getCertificateWorkflow:"CertificateWorkflowResponse",resumeCertificateWorkflow:"CertificateWorkflowResponse",
  getCertificateProgress: "CertificateProgress",
  getCertificateDeployment: "CertificateDeployment",
  selectCertificateDeployment: "CertificateDeployment",
  ackAgentCertificateReceived: "AgentCertificateReceivedAck",
  getAgentIssuedCertificates: "AgentCertificateTasks",
  getAgentIssuedCertificate: "AgentIssuedCertificate",
  getLatestCertificateTask: "LatestCertificateTask",
  createCertificateTask: "CertificateTask",
  getCertificateTask: "CertificateTask",
  cancelCertificateTask: "Ok",
  getAgentCertificateTasks: "AgentCertificateTasks",
  submitAgentCertificateCSR: "CertificateCSRAck",
};

export const latestCertificateTaskSchema = z
  .object({ task: certificateTaskSchema.nullable() })
  .strict();

// Agent-only public certificate material; no issuer account, claim, or private key.
export const agentIssuedCertificateSchema = certificateRequestIntentSchema
  .extend({
    csr_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    chain_pem: z
      .string()
      .min(1)
      .max(1024 * 1024),
    fingerprint_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    not_before: z.iso.datetime(),
    not_after: z.iso.datetime(),
  })
  .strict()
  .refine((v) => Date.parse(v.not_after) > Date.parse(v.not_before));

export const agentCertificateReceivedSchema = z
  .object({
    request_id: z.uuid(),
    csr_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    fingerprint_sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export const agentCertificateReceivedAckSchema = agentCertificateReceivedSchema
  .extend({ state: z.literal("received") })
  .strict();

export const certificateDeploymentSchema = z
  .object({
    request_id: z.uuid(),
    machine_id: z.uuid(),
    node_id: z.uuid(),
    node_revision: z.number().int().positive(),
    loading: z
      .object({
        state: z.enum(["unavailable", "loaded", "stale"]),
        sampled_at: z.iso.datetime().nullable(),
        valid_until: z.iso.datetime().nullable(),
      })
      .strict(),
    received_at: z.number().int().nullable(),
    deployment: z
      .object({
        desired_revision: z.number().int().positive(),
        created_at: z.number().int(),
        selected: z.boolean(),
        configuration_current: z.boolean(),
      })
      .strict()
      .nullable(),
  })
  .strict();

export const certificateProgressSchema = z
  .object({
    request_id: z.uuid(),
    machine_id: z.uuid(),
    node_id: z.uuid(),
    node_revision: z.number().int().positive(),
    phase: z.enum([
      "preparing",
      "validating_domain",
      "issuing",
      "awaiting_receipt",
      "ready_to_deploy",
      "awaiting_loading",
      "loaded",
      "stale",
      "configuration_changed",
      "blocked",
      "failed",
      "cancelled",
    ]),
    attention: z.enum([
      "none",
      "authorization_changed",
      "external_result_unknown",
      "dns_cleanup_required",
    ]),
    unresolved_external: z.boolean(),
    cleanup: z.enum(["none", "pending", "confirmed"]),
    authorization_current: z.boolean(),
    loading: certificateDeploymentSchema.shape.loading,
  })
  .strict();

export const automaticCertificateInputSchema=certificateTaskCreateSchema.extend({deploy:z.boolean().default(true)});
export const certificateWorkflowSchema=z.object({request_id:z.uuid(),state:z.enum(['active','attention','cancel_requested','completed','cancelled','failed']),stage:z.enum(['preparing','order','dns','challenge','issuance','delivery','loading','cleanup']),revision:z.number().int().positive(),deploy:z.boolean(),deadline:z.number().int(),next_run_at:z.number().int(),attempts:z.number().int().nonnegative(),last_error:z.enum(['authorization_changed','stage_budget_exhausted','authorization_failed','execution_unavailable']).nullable(),created_at:z.number().int(),updated_at:z.number().int()}).strict();
export const certificateWorkflowResponseSchema=z.object({workflow:certificateWorkflowSchema.nullable()}).strict();

export const certificateRenewalInputSchema=z.object({enabled:z.boolean(),request_id:z.uuid(),revision:z.number().int().nonnegative()}).strict();
export const certificateRenewalResponseSchema=z.object({policy:z.object({node_id:z.uuid(),state:z.enum(['active','disabled','attention']),revision:z.number().int().positive(),base_request_id:z.uuid(),next_run_at:z.number().int(),active_request_id:z.uuid().nullable(),last_error:z.enum(['authorization_changed','execution_unavailable','renewal_failed']).nullable(),updated_at:z.number().int()}).strict().nullable()}).strict();

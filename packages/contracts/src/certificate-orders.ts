import { certificateRequestIntentSchema } from "./certificate-requests.ts";
// Public safe order state and private issuer transport contracts.
import { z } from "zod";
import { certificateSigningRequestSchema } from "./certificate-requests.ts";
export const certificateEnvironmentSchema = z.enum(["staging", "production"]);
const caOrigins = { staging: "https://acme-staging-v02.api.letsencrypt.org", production: "https://acme-v02.api.letsencrypt.org" } as const;
export function certificateEnvironmentForURL(raw: string): "staging" | "production" {
 const origin = new URL(raw).origin;
 if (origin === caOrigins.staging) return "staging";
 if (origin === caOrigins.production) return "production";
 throw new Error("Unsupported certificate CA");
}
function sameCA(...urls: Array<string | undefined | null>) {
 const origins = urls.filter((url): url is string => !!url).map(url => new URL(url).origin);
 return origins.every(origin => origin === origins[0]);
}
export const certificateOrderURLSchema = z
  .string()
  .max(2048)
  .refine((raw) => {
    try {
      const u = new URL(raw);
      return (
        Object.values(caOrigins).some(origin => u.origin === origin) &&
        u.protocol === "https:" &&
        !u.username &&
        !u.password &&
        !u.search &&
        !u.hash &&
        u.pathname !== "/" &&
        u.href === raw
      );
    } catch {
      return false;
    }
  });
export const certificateAccountBindingSchema = z
  .object({
    account_url: certificateOrderURLSchema,
    // SHA-256 of DER SubjectPublicKeyInfo for the P-256 account public key.
    account_key_sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export const certificateIssuerOriginSchema = z
  .string()
  .max(512)
  .refine((raw) => {
    try {
      const u = new URL(raw);
      return (
        u.protocol === "https:" &&
        !u.username &&
        !u.password &&
        u.origin === raw
      );
    } catch {
      return false;
    }
  });
export const certificateIssuerBindingSchema =
  certificateAccountBindingSchema.extend({
    issuer_origin: certificateIssuerOriginSchema,
    issuer_id: certificateSigningRequestSchema.shape.request_id,
  });
export const certificateOrderRecordSchema =
  certificateAccountBindingSchema.extend({
    request_id: certificateSigningRequestSchema.shape.request_id,
    csr_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    state: z.enum(["prepared", "submitted", "order_known"]),
    order_url: certificateOrderURLSchema.nullable(),
    created_at: z.number().int(),
    updated_at: z.number().int(),
    authorization_current: z.boolean(),
    issuer_origin: certificateIssuerOriginSchema.nullable(),
    issuer_id: certificateSigningRequestSchema.shape.request_id.nullable(),
  }).refine(v => sameCA(v.account_url, v.order_url));
export const certificateOrderClaimSchema =
  certificateSigningRequestSchema.extend({
    claim_id: certificateSigningRequestSchema.shape.request_id,
    issuer_origin: certificateIssuerOriginSchema,
    issuer_id: certificateSigningRequestSchema.shape.request_id,
    account_url: certificateOrderURLSchema,
    account_key_sha256:
      certificateAccountBindingSchema.shape.account_key_sha256,
  });

// Private control-plane <-> issuer receipt; no member API capability is implied.
export const certificateIssuerReceiptSchema = certificateIssuerBindingSchema
  .extend({
    claim_id: z.uuid(),
    request_id: z.uuid(),
    csr_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    state: z.enum(["submitted", "order_known"]),
    order_url: certificateOrderURLSchema.optional(),
  })
  .refine(
    (value) =>
      (value.state === "order_known") === (value.order_url !== undefined) && sameCA(value.account_url, value.order_url),
  );

const orderPath =
  "/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks/{taskId}/order";
export const certificateOrderOperations = [
  {
    id: "getCertificateOrder",
    method: "GET",
    path: orderPath,
    authentication: "session_or_key",
  },
  {
    id: "startCertificateOrder",
    method: "POST",
    path: orderPath + "/start",
    authentication: "session_or_key",
  },
  {
    id: "recoverCertificateOrder",
    method: "POST",
    path: orderPath + "/recover",
    authentication: "session_or_key",
  },
  {
    id: "retryCertificateOrder",
    method: "POST",
    path: orderPath + "/retry",
    authentication: "session_or_key",
  },
] as const;
export const certificateOrderScopes = {
  getCertificateOrder: "machines:read",
  startCertificateOrder: "machines:write",
  recoverCertificateOrder: "machines:read",
  retryCertificateOrder: "machines:write",
} as const;
export const certificateOrderResponses = {
  getCertificateOrder: "CertificateOrder",
  startCertificateOrder: "CertificateOrder",
  recoverCertificateOrder: "CertificateOrder",
  retryCertificateOrder: "CertificateOrder",
};

// Private issuer observation; actual DNS writes require independent current grants.
export const certificateDNSProofSchema = certificateRequestIntentSchema
  .extend({
    order_url: certificateOrderURLSchema,
    authorization_url: certificateOrderURLSchema,
    authorization_state: z.enum(["pending", "valid"]),
    challenge_url: certificateOrderURLSchema.optional(),
    challenge_state: z.enum(["pending", "processing", "valid"]).optional(),
    name: z.string().max(253).optional(),
    value: z
      .string()
      .regex(/^[A-Za-z0-9_-]{43}$/)
      .optional(),
  })
  .superRefine((v, ctx) => {
    if (!sameCA(v.order_url, v.authorization_url, v.challenge_url)) ctx.addIssue({code:"custom", message:"Mixed certificate CA environments"});
    const hasProof =
      v.challenge_url !== undefined &&
      v.challenge_state !== undefined &&
      v.name === "_acme-challenge." + v.server_name &&
      v.value !== undefined;
    const absent =
      v.challenge_url === undefined &&
      v.challenge_state === undefined &&
      v.name === undefined &&
      v.value === undefined;
    if (v.authorization_state === "pending" ? !hasProof : !absent)
      ctx.addIssue({
        code: "custom",
        message: "DNS proof does not match authorization state",
      });
  });
export const certificateIssuerDNSReceiptSchema = certificateIssuerReceiptSchema
  .safeExtend({
    state: z.literal("order_known"),
    order_url: certificateOrderURLSchema,
    proof: certificateDNSProofSchema,
  })
  .refine(
    (v) =>
      v.proof.order_url === v.order_url && v.proof.request_id === v.request_id,
  );

export const certificateTXTVisibilitySchema = z
  .object({
    state: z.enum([
      "visible",
      "missing",
      "alias",
      "unavailable",
      "not_required",
    ]),
    observed_at: z.number().int().nonnegative(),
    ttl: z.number().int().min(0).max(4294967295),
    dnssec_verified: z.boolean(),
  })
  .strict()
  .refine((v) => v.state === "visible" || v.ttl === 0);
export const certificateIssuerDNSVisibilitySchema =
  certificateIssuerDNSReceiptSchema
    .safeExtend({
      visibility: certificateTXTVisibilitySchema,
    })
    .refine(
      (v) =>
        (v.proof.authorization_state === "valid") ===
        (v.visibility.state === "not_required"),
    );

export const certificateChallengeClaimSchema = certificateOrderClaimSchema
  .extend({
    proof: certificateDNSProofSchema,
  })
  .refine(
    (v) =>
      v.proof.authorization_state === "pending" &&
      v.proof.challenge_state === "pending" &&
      [
        "request_id",
        "machine_id",
        "node_id",
        "node_revision",
        "server_name",
      ].every(
        (key) =>
          v.proof[key as keyof typeof v.proof] === v[key as keyof typeof v],
      ),
  );
export const certificateChallengeReceiptSchema =
  certificateIssuerDNSReceiptSchema
    .safeExtend({
      acceptance_state: z.enum(["submitted", "pending", "processing", "valid"]),
    })
    .refine(
      (v) =>
        v.proof.authorization_state === "pending" &&
        v.proof.challenge_state === "pending",
    );

export const certificateAuthorizationObservationSchema =
  certificateRequestIntentSchema
    .extend({
      order_url: certificateOrderURLSchema,
      authorization_url: certificateOrderURLSchema,
      order_state: z.enum([
        "pending",
        "ready",
        "processing",
        "valid",
        "invalid",
      ]),
      authorization_state: z.enum([
        "pending",
        "valid",
        "invalid",
        "revoked",
        "deactivated",
        "expired",
      ]),
      order_expires_at: z.number().int().positive().optional(),
      authorization_expires_at: z.number().int().positive().optional(),
      observed_at: z.number().int().positive(),
      state: z.enum(["pending", "valid", "failed"]),
      reason: z
        .enum([
          "order_invalid",
          "order_expired",
          "authorization_invalid",
          "authorization_revoked",
          "authorization_deactivated",
          "authorization_expired",
        ])
        .optional(),
    })
    .refine((v) => {
      if (!sameCA(v.order_url,v.authorization_url)) return false;
      const reason =
        v.order_state === "invalid"
          ? "order_invalid"
          : v.order_expires_at !== undefined &&
              v.order_expires_at <= v.observed_at
            ? "order_expired"
            : v.authorization_state === "invalid"
              ? "authorization_invalid"
              : v.authorization_state === "revoked"
                ? "authorization_revoked"
                : v.authorization_state === "deactivated"
                  ? "authorization_deactivated"
                  : v.authorization_state === "expired" ||
                      (v.authorization_expires_at !== undefined &&
                        v.authorization_expires_at <= v.observed_at)
                    ? "authorization_expired"
                    : undefined;
      return (
        v.reason === reason &&
        v.state ===
          (reason
            ? "failed"
            : v.authorization_state === "valid"
              ? "valid"
              : "pending")
      );
    });
export const certificateAuthorizationReceiptSchema =
  certificateIssuerReceiptSchema
    .safeExtend({
      state: z.literal("order_known"),
      order_url: certificateOrderURLSchema,
      authorization: certificateAuthorizationObservationSchema,
    })
    .refine(
      (v) =>
        v.authorization.request_id === v.request_id &&
        v.authorization.order_url === v.order_url,
    );

// Private transport material, never a public member response or deployment ACK.
export const certificateIssuedChainSchema = certificateRequestIntentSchema
  .extend({
    csr_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    order_url: certificateOrderURLSchema,
    certificate_url: certificateOrderURLSchema,
    chain_pem: z
      .string()
      .min(1)
      .max(1024 * 1024)
      .regex(
        /^(?:-----BEGIN CERTIFICATE-----\n[A-Za-z0-9+/=\n]+\n-----END CERTIFICATE-----\n){1,10}$/,
      ),
    fingerprint_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    not_before: z.iso.datetime(),
    not_after: z.iso.datetime(),
  })
  .refine((v) => Date.parse(v.not_after) > Date.parse(v.not_before) && sameCA(v.order_url, v.certificate_url));
export const certificateIssuanceReceiptSchema = certificateIssuerReceiptSchema
  .safeExtend({
    state: z.literal("order_known"),
    order_url: certificateOrderURLSchema,
    issuance_state: z.enum(["submitted", "issued"]),
    certificate: certificateIssuedChainSchema.optional(),
  })
  .refine((v) =>
    v.issuance_state === "submitted"
      ? v.certificate === undefined
      : v.certificate !== undefined &&
        v.certificate.request_id === v.request_id &&
        v.certificate.csr_sha256 === v.csr_sha256 &&
        v.certificate.order_url === v.order_url,
  );

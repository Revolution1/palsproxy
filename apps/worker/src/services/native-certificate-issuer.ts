import type { Bindings } from "../types.ts";
import { certificateEnvironmentSchema, certificateIssuerBindingSchema } from "@palsproxy/contracts";
import { AcmeClient, AcmeClientError } from "../adapters/acme-client.ts";
import { CertificateTXTResolver } from "../adapters/certificate-txt-resolver.ts";
import { NativeAcmeOrders } from "./native-acme-orders.ts";
import { NativeAcmeIssuance } from "./native-acme-issuance.ts";
import { letsEncryptRoots } from "../trust/letsencrypt-roots.ts";

export async function nativeCertificateIssuer(env: Bindings, pins: unknown, fetcher: typeof fetch) {
  try {
    if ((env.DATABASE_PROVIDER === "postgres" ? !env.PG_IDENTITY_RPC && !env.PG : !env.DB) || !env.CERTIFICATE_ISSUER_ACCOUNT_JWK || env.CERTIFICATE_ISSUER_ACCOUNT_JWK.length > 4096) throw new AcmeClientError();
    const binding = certificateIssuerBindingSchema.parse(pins);
    const environment = certificateEnvironmentSchema.parse(env.CERTIFICATE_ISSUER_ENVIRONMENT ?? "staging");
    const client = await AcmeClient.fromKey(environment, JSON.parse(env.CERTIFICATE_ISSUER_ACCOUNT_JWK), fetcher);
    return new NativeAcmeIssuance(new NativeAcmeOrders(env.DB!, client, binding, env), env.CERTIFICATE_ISSUER_TRUST_ROOTS_PEM ?? letsEncryptRoots[environment], new CertificateTXTResolver(fetcher));
  } catch { throw new AcmeClientError(); }
}

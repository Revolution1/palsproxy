import {PgCertificateTasks} from "../repositories/postgres/certificate-tasks.ts";
import type { Bindings } from "../types.ts";
import { siteDNSConfig } from "../domain/site-dns.ts";
import { CertificateIssuer } from "../adapters/certificate-issuer.ts";
import { SiteCertificateDispatchRepository } from "../repositories/site-certificate-dispatch.ts";
export async function dispatchSiteCertificates(env: Bindings, limit = 10) {
  if (env.SITE_DNS_CERTIFICATES_ENABLED !== "true") return;
  const config = siteDNSConfig(env);
  if (!config) return;
  const binding = new CertificateIssuer(env).binding();
  await (env.DATABASE_PROVIDER==="postgres"?new PgCertificateTasks(env):new SiteCertificateDispatchRepository(env.DB)).dispatch(config, binding, limit);
}

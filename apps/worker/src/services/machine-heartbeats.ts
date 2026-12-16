import { machineHeartbeatSchema } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import {
  heartbeatStore,
  type HeartbeatStore,
} from "../repositories/heartbeat-store.ts";
import { authStore, type AuthStore } from "../repositories/identity.ts";
import { digest } from "./setup.ts";
import { distributionClientIP } from "./client-ip.ts";
import { siteDNSAddresses } from "../domain/site-dns.ts";
import { AppError } from "./errors.ts";

// Only trust the Worker request metadata. This describes the Agent connection, not a measured proxy exit.
export function observedRegion(request: Request) {
  const country = (request as {cf?: {country?: unknown}}).cf?.country;
  return typeof country === "string" && /^[A-Z]{2}$/.test(country) && country !== "XX" ? country : undefined;
}

export function observedPublicIP(request: Request, env: Bindings) {
  const ip = distributionClientIP(request, env);
  if (!ip) return undefined;
  const { ipv4, ipv6 } = siteDNSAddresses(ip);
  return ipv4[0] ?? ipv6[0];
}

export class MachineHeartbeatService {
  readonly repo: HeartbeatStore;
  readonly auth: AuthStore;
  constructor(env: Bindings) {
    this.repo = heartbeatStore(env);
    this.auth = authStore(env);
  }
  async receive(authorization: string | undefined, input: unknown, observed_region?: string, observed_ip?: string) {
    // Member keys and subscription links are intentionally different credential types.
    if (!authorization || !/^Bearer pm_[a-f0-9]{64}$/.test(authorization))
      throw new AppError("authentication_required", 401, "需要有效机器凭证。");
    const hash = await digest(authorization.slice(7));
    const identity = await this.repo.machineIdentity(hash);
    if (!identity)
      throw new AppError("authentication_required", 401, "机器凭证已失效。");
    await this.auth.limit(
      await digest("machine-heartbeat:" + identity.machine_id),
      Math.floor(Date.now() / 1000),
      60,
      12,
    );
    const report = machineHeartbeatSchema.safeParse(input);
    if (!report.success)
      throw new AppError("invalid_input", 400, "心跳内容无效。");
    return this.repo.receive(hash, { ...report.data, observed_region, observed_ip });
  }
}

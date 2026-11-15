import { PgCertificateDeployments } from "../repositories/postgres/certificate-deployments.ts";
import {usesManagedTLS} from "@palsproxy/contracts";
import {NodeConfigService} from "./node-configs.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { MachineCertificatesRepository } from "../repositories/machine-certificates.ts";
export class MachineCertificatesService {
  readonly repo: Pick<MachineCertificatesRepository,"list">;
  readonly p: Principal;
 readonly nodes: NodeConfigService;
  constructor(env: Bindings, p: Principal) {
    this.repo = env.DATABASE_PROVIDER === "postgres" ? new PgCertificateDeployments(env) : new MachineCertificatesRepository(env.DB);
    this.p = p;
 this.nodes = new NodeConfigService(env,p);
  }
  async list(machineId: string) {
    const tlsNodes = new Map<string,number>();
    let cursor: string | null = null;
    do {
      const page = await this.nodes.list(machineId,cursor ? {cursor} : {});
      for(const node of page.items) if(usesManagedTLS(node.settings)) tlsNodes.set(node.node_id,node.revision);
      cursor = page.next_cursor;
    } while(cursor);
    const result = await this.repo.list(this.p,machineId);
    return {...result,items:result.items.filter(node=>tlsNodes.get(node.node_id)===node.revision)};
  }
}

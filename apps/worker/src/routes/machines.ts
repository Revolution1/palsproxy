import {rolloutStatus, siteRollout} from "../services/agent-rollout.ts";
import {AgentCapacityService} from "../services/agent-capacity.ts";
import {z, resumeRolloutSchema} from "@palsproxy/contracts";
import {NodeDNSExpectationsService} from "../services/node-dns-expectations.ts";
import {nodeDNSExpectationInputSchema} from "@palsproxy/contracts";
import {NodeHealthService} from "../services/node-health.ts";
import {NodeStateService} from "../services/node-state.ts";
import {nodeStateSchema} from "@palsproxy/contracts";
import {ResourceHistoryService} from "../services/resource-history.ts";
import { nodeDNSCheckInputSchema } from "@palsproxy/contracts";
import { NodeDNSService } from "../services/node-dns.ts";
import { MachineCertificatesService } from "../services/machine-certificates.ts";
import { PresenceHistoryService } from "../services/presence-history.ts";
import { MachineTrafficService } from "../services/machine-traffic.ts";
import { MachinePresenceService } from "../services/machine-presence.ts";
import { MachineUsageService } from "../services/machine-usage.ts";
import { nodeProvisionUpdateSchema, nodeArchiveSchema, nodeProvisionSchema, nodeCreatedSchema } from "@palsproxy/contracts";
import { NodeConfigService } from "../services/node-configs.ts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  machineEnrollmentIssueSchema,
  machineRevokeSchema, machineDeleteSchema,
  machineCalibrationSchema,
  machineRecordSchema,
  machineInputSchema,
} from "@palsproxy/contracts";
import { AppError } from "../services/errors.ts";
import type { AppEnv } from "../types.ts";
import { businessPrincipal } from "./business.ts";
import { id, body, revision } from "./input.ts";
import { MachineService } from "../services/machines.ts";
export const machineRoutes = new Hono<AppEnv>();
machineRoutes.get("/admin/agent-rollout", async (c) => {
  c.header("Cache-Control", "no-store");
  return c.json(await siteRollout(c.env, await businessPrincipal(c, "authenticated")));
});
machineRoutes.post("/admin/agent-rollout/resume", bodyLimit({maxSize:1024}), async (c) => {
  const p = await businessPrincipal(c, "authenticated");
  return c.json(await siteRollout(c.env, p, await body(c, resumeRolloutSchema)));
});
machineRoutes.get("/machines/:id/rollout",async c=>{
 c.header("Cache-Control","no-store");
 return c.json(await rolloutStatus(c.env,await businessPrincipal(c,"authenticated"),id(c)));
});
machineRoutes.get("/machines/capacity",async c=>{await businessPrincipal(c,"authenticated");c.header("Cache-Control","no-store");return c.json(await new AgentCapacityService(c.env).read())});
machineRoutes.get('/machines/:id/nodes/:nodeId/dns-expectation',async c=>{c.header('Cache-Control','no-store');return c.json(await new NodeDNSExpectationsService(c.env,await businessPrincipal(c,"authenticated")).read(id(c),id(c,'nodeId')));});
machineRoutes.put('/machines/:id/nodes/:nodeId/dns-expectation',bodyLimit({maxSize:4096,onError:()=>{throw new AppError('request_too_large',413,'请求过大。');}}),async c=>c.json(await new NodeDNSExpectationsService(c.env,await businessPrincipal(c,"authenticated")).save(id(c),id(c,'nodeId'),revision(c),await body(c,nodeDNSExpectationInputSchema),c.req.header('Idempotency-Key'))));
machineRoutes.get("/machines/:id/nodes/:nodeId/dns-check",async c=>{c.header("Cache-Control","no-store");return c.json(await new NodeDNSService(c.env,await businessPrincipal(c,"authenticated")).observation(id(c),c.req.param("nodeId")));});
machineRoutes.get("/machines/:id/nodes/:nodeId/health",async c=>{c.header("Cache-Control","no-store");return c.json(await new NodeHealthService(c.env,await businessPrincipal(c,"authenticated")).read(id(c),c.req.param("nodeId")));});
machineRoutes.post("/machines/:id/nodes/:nodeId/dns-check",bodyLimit({maxSize:4096,onError:()=>{throw new AppError("request_too_large",413,"请求过大。");}}),async(c)=>{c.header("Cache-Control","no-store");const p=await businessPrincipal(c,"authenticated");await body(c,nodeDNSCheckInputSchema);try{return c.json(await new NodeDNSService(c.env,p).check(id(c),c.req.param("nodeId")));}catch(e){if(e instanceof AppError&&e.status===429)c.header("Retry-After","60");throw e;}});
machineRoutes.get("/machines/:id/certificates",async(c)=>{c.header("Cache-Control","no-store");return c.json(await new MachineCertificatesService(c.env,await businessPrincipal(c,"authenticated")).list(id(c)));});
machineRoutes.get("/machines/:id/resources/history",async c=>{c.header("Cache-Control","no-store");return c.json(await new ResourceHistoryService(c.env,await businessPrincipal(c,"authenticated")).read(id(c),c.req.query()));});
machineRoutes.get("/machines/:id/presence/history",async(c)=>{c.header("Cache-Control","no-store");return c.json(await new PresenceHistoryService(c.env,await businessPrincipal(c,"authenticated")).read(id(c),c.req.query()));});
machineRoutes.get("/machines/:id/traffic",async(c)=>{c.header("Cache-Control","no-store");return c.json(await new MachineTrafficService(c.env,await businessPrincipal(c,"authenticated")).read(id(c),c.req.query()));});
machineRoutes.get("/machines/:id/presence",async(c)=>{c.header("Cache-Control","no-store");return c.json(await new MachinePresenceService(c.env,await businessPrincipal(c,"authenticated")).list(id(c),c.req.query("cursor")??"",c.req.query("node_id")??""));});
machineRoutes.get("/machines/:id/usage",async(c)=>{c.header("Cache-Control","no-store");return c.json(await new MachineUsageService(c.env,await businessPrincipal(c,"authenticated")).list(id(c),c.req.query("cursor")??"",c.req.query("node_id")??""));});
machineRoutes.put("/machines/:id/nodes/:nodeId",bodyLimit({maxSize:65536,onError:()=>{throw new AppError("request_too_large",413,"请求超过 64 KB。");}}),async(c)=>c.json(await new NodeConfigService(c.env,await businessPrincipal(c,"authenticated")).updateFromSharing(id(c),c.req.param("nodeId"),revision(c),await body(c,nodeProvisionUpdateSchema))));
machineRoutes.put("/machines/:id/nodes/:nodeId/state",bodyLimit({maxSize:4096,onError:()=>{throw new AppError("request_too_large",413,"请求超过 4 KB。");}}),async(c)=>c.json(await new NodeStateService(c.env,await businessPrincipal(c,"authenticated")).set(id(c),c.req.param("nodeId"),revision(c),await body(c,nodeStateSchema))));
machineRoutes.post("/machines/:id/nodes/:nodeId/archive",bodyLimit({maxSize:4096,onError:()=>{throw new AppError("request_too_large",413,"请求超过 4 KB。");}}),async(c)=>c.json(await new NodeConfigService(c.env,await businessPrincipal(c,"authenticated")).archive(id(c),c.req.param("nodeId"),revision(c),await body(c,nodeArchiveSchema))));
machineRoutes.get("/machines/:id/nodes",async(c)=>{c.header("Cache-Control","no-store");return c.json(await new NodeConfigService(c.env,await businessPrincipal(c,"authenticated")).list(id(c),c.req.query()));});
machineRoutes.get("/machines/:id/nodes/:nodeId",async(c)=>{c.header("Cache-Control","no-store");return c.json(await new NodeConfigService(c.env,await businessPrincipal(c,"authenticated")).get(id(c),c.req.param("nodeId")));});
machineRoutes.post("/machines/:id/nodes",bodyLimit({maxSize:65536,onError:()=>{throw new AppError("request_too_large",413,"请求超过 64 KB。");}}),async(c)=>{
 const service=new NodeConfigService(c.env,await businessPrincipal(c,"authenticated"));
 return c.json(nodeCreatedSchema.parse(await service.provisionIdempotent(id(c),revision(c),await body(c,nodeProvisionSchema),c.req.header("Idempotency-Key"))),201);
});
machineRoutes.put(
  "/machines/:id/traffic-calibration",
  bodyLimit({ maxSize: 1024, onError: () => {
    throw new AppError("request_too_large", 413, "请求超过 1 KB。");
  }}),
  async (c) => c.json(await new MachineService(
    c.env, await businessPrincipal(c, "authenticated"),
  ).calibrate(id(c), revision(c), await body(c, machineCalibrationSchema))),
);
machineRoutes.put(
  "/machines/:id/record",
  bodyLimit({
    maxSize: 4096,
    onError: () => {
      throw new AppError("request_too_large", 413, "请求超过 4 KB。");
    },
  }),
  async (c) =>
    c.json(
      await new MachineService(
        c.env,
        await businessPrincipal(c, "authenticated"),
      ).setRecord(id(c), revision(c), await body(c, machineRecordSchema)),
    ),
);
machineRoutes.get("/machines/:id/delete-impact", async (c) => {
  c.header("Cache-Control", "no-store");
  return c.json(
    await new MachineService(
      c.env,
      await businessPrincipal(c, "authenticated"),
    ).deleteImpact(id(c)),
  );
});
for (const action of ["delete", "reset-pairing"] as const) {
  machineRoutes.post(
    "/machines/:id/" + action,
    bodyLimit({
      maxSize: 4096,
      onError: () => {
        throw new AppError("request_too_large", 413, "请求超过 4 KB。");
      },
    }),
    async (c) => {
      const service = new MachineService(
        c.env,
        await businessPrincipal(c, "authenticated"),
      );
      if (action === "delete") {
        const input = await body(c, machineDeleteSchema);
        return c.json(
          await service.changeConnection(id(c), revision(c), input.impact),
        );
      }
      await body(c, machineRevokeSchema);
      return c.json(await service.changeConnection(id(c), revision(c)));
    },
  );
}
machineRoutes.post(
  "/machines/:id/revoke",
  bodyLimit({
    maxSize: 4096,
    onError: () => {
      throw new AppError("request_too_large", 413, "请求超过 4 KB。");
    },
  }),
  async (c) => {
    const service = new MachineService(
      c.env,
      await businessPrincipal(c, "authenticated"),
    );
    await body(c, machineRevokeSchema);
    return c.json(await service.revoke(id(c), revision(c)));
  },
);
machineRoutes.post(
  "/machines/:id/enrollment",
  bodyLimit({
    maxSize: 4096,
    onError: () => {
      throw new AppError("request_too_large", 413, "请求超过 4 KB。");
    },
  }),
  async (c) => {
    const service = new MachineService(
      c.env,
      await businessPrincipal(c, "authenticated"),
    );
    await body(c, machineEnrollmentIssueSchema);
    return c.json(
      await service.issueEnrollment(
        id(c),
        revision(c),
        c.req.header("Idempotency-Key"),
      ),
    );
  },
);
machineRoutes.post(
  "/machines",
  bodyLimit({
    maxSize: 4096,
    onError: () => {
      throw new AppError("request_too_large", 413, "请求超过 4 KB。");
    },
  }),
  async (c) =>
    c.json(
      await new MachineService(
        c.env,
        await businessPrincipal(c, "authenticated"),
      ).create(
        await body(c, machineInputSchema),
        c.req.header("Idempotency-Key"),
      ),
      201,
    ),
);
machineRoutes.put(
  "/machines/:id",
  bodyLimit({
    maxSize: 4096,
    onError: () => {
      throw new AppError("request_too_large", 413, "请求超过 4 KB。");
    },
  }),
  async (c) =>
    c.json(
      await new MachineService(
        c.env,
        await businessPrincipal(c, "authenticated"),
      ).rename(id(c), revision(c), await body(c, machineInputSchema)),
    ),
);
machineRoutes.get("/machines", async (c) =>
  c.json(
    await new MachineService(
      c.env,
      await businessPrincipal(c, "authenticated"),
    ).list(c.req.query()),
  ),
);
machineRoutes.get("/machines/summary",async c=>{c.header("Cache-Control","no-store");return c.json(await new MachineService(c.env,await businessPrincipal(c,"authenticated")).fleet());});
machineRoutes.get("/machines/:id", async (c) =>
  c.json(
    await new MachineService(
      c.env,
      await businessPrincipal(c, "authenticated"),
    ).get(id(c)),
  ),
);

machineRoutes.get("/traffic",async(c)=>{c.header("Cache-Control","no-store");return c.json(await new MachineUsageService(c.env,await businessPrincipal(c,"authenticated")).traffic(c.req.query()));});
machineRoutes.get("/machines/:id/usage-summary",async(c)=>{c.header("Cache-Control","no-store");return c.json(await new MachineUsageService(c.env,await businessPrincipal(c,"authenticated")).summary(id(c)));});

machineRoutes.get('/machines/:id/nodes/:nodeId/archive-impact',async c=>c.json(await new NodeConfigService(c.env,await businessPrincipal(c,"authenticated")).archiveImpact(id(c),id(c,'nodeId'))));



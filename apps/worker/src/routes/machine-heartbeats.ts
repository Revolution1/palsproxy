import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppEnv } from "../types.ts";
import { MachineHeartbeatService, observedPublicIP, observedRegion } from "../services/machine-heartbeats.ts";
import { AppError } from "../services/errors.ts";
export const machineHeartbeatRoutes = new Hono<AppEnv>();
machineHeartbeatRoutes.post("/agent/heartbeat", bodyLimit({maxSize:4096,onError:()=>{throw new AppError("request_too_large",413,"心跳请求过大。");}}), async(c)=>{
  if(!c.req.header("Content-Type")?.toLowerCase().startsWith("application/json")) throw new AppError("invalid_input",400,"请求需要 JSON。");
  let input;
  try {input=await c.req.json();} catch {throw new AppError("invalid_input",400,"请求需要 JSON。");}
  try {return c.json(await new MachineHeartbeatService(c.env).receive(c.req.header("Authorization"),input,observedRegion(c.req.raw), observedPublicIP(c.req.raw, c.env)));}
  catch(error){if(error instanceof AppError && error.status===429)c.header("Retry-After","60");throw error;}
});

import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppEnv } from "../types.ts";
import { AgentPresenceService } from "../services/agent-presence.ts";
import { AppError } from "../services/errors.ts";
export const agentPresenceRoutes=new Hono<AppEnv>();
agentPresenceRoutes.post("/agent/presence",bodyLimit({maxSize:16*1024*1024,onError:()=>{throw new AppError("request_too_large",413,"在线快照请求过大。");}}),async(c)=>{
  if(c.req.header("Content-Type")?.split(";")[0]?.trim().toLowerCase()!=="application/json")throw new AppError("invalid_input",400,"请求需要 JSON。");
  let input;try{input=await c.req.json();}catch{throw new AppError("invalid_input",400,"请求需要 JSON。");}
  c.header("Cache-Control","no-store");
  try{return c.json(await new AgentPresenceService(c.env).receive(c.req.header("Authorization"),input));}
  catch(error){if(error instanceof AppError&&error.status===429)c.header("Retry-After","60");throw error;}
});

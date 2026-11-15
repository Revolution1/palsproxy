import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppEnv } from "../types.ts";
import { AgentUsageService } from "../services/agent-usage.ts";
import { AppError } from "../services/errors.ts";
export const agentUsageRoutes=new Hono<AppEnv>();
agentUsageRoutes.post("/agent/usage",bodyLimit({maxSize:256*1024,onError:()=>{throw new AppError("request_too_large",413,"用量请求过大。");}}),async(c)=>{
  if(c.req.header("Content-Type")?.split(";")[0]?.trim().toLowerCase()!=="application/json")throw new AppError("invalid_input",400,"请求需要 JSON。");
  let input;try{input=await c.req.json();}catch{throw new AppError("invalid_input",400,"请求需要 JSON。");}
  c.header("Cache-Control","no-store");
  try{return c.json(await new AgentUsageService(c.env).receive(c.req.header("Authorization"),input));}
  catch(error){if(error instanceof AppError&&error.status===429)c.header("Retry-After","60");throw error;}
});

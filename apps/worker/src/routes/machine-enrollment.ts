import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { machineEnrollmentInputSchema } from "@palsproxy/contracts";
import type { AppEnv } from "../types.ts";
import { MachineEnrollmentService } from "../services/machine-enrollment.ts";
import { AppError } from "../services/errors.ts";
import { body } from "./input.ts";
export const machineEnrollmentRoutes = new Hono<AppEnv>();
machineEnrollmentRoutes.post("/agent/enroll",bodyLimit({maxSize:4096,onError:()=>{throw new AppError("request_too_large",413,"配对请求过大。");}}),async(c)=>{
  try {return c.json(await new MachineEnrollmentService(c.env).enroll(c.req.header("Authorization"),await body(c,machineEnrollmentInputSchema)));}
  catch(error){if(error instanceof AppError && error.status===429)c.header("Retry-After","60");throw error;}
});

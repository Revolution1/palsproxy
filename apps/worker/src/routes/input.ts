import type { Context } from "hono";
import { z, validationIssues, type ResponseSchema } from "@palsproxy/contracts";
import type { AppEnv } from "../types.ts";
import { AppError } from "../services/errors.ts";
type C = Context<AppEnv>;
export async function body<T>(c: C, schema: ResponseSchema<T>) {
  if (
    !c.req.header("Content-Type")?.toLowerCase().startsWith("application/json")
  )
    throw new AppError("invalid_input", 400, "请求需要 JSON。");
  let input;
  try {
    input = await c.req.json();
  } catch {
    throw new AppError("invalid_input", 400, "请求需要 JSON。");
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success)
    throw new AppError(
      "invalid_input",
      400,
      "请检查输入。",
      false,
      validationIssues(parsed.error.issues),
    );
  return parsed.data;
}
export function revision(c: C) {
  const raw = c.req.header("If-Match");
  if (!raw || !/^"[1-9][0-9]*"$/.test(raw))
    throw new AppError("revision_required", 400, "需要当前版本。");
  const n = Number(raw.slice(1, -1));
  if (!Number.isSafeInteger(n))
    throw new AppError("invalid_input", 400, "版本无效。");
  return n;
}
export function id(c: C,parameter="id") {
  const p = z.uuid().safeParse(c.req.param(parameter));
  if (!p.success) throw new AppError("invalid_input", 400, "ID 无效。");
  return p.data;
}
export function cursor(c: C) {
  const v = c.req.query("cursor") ?? "";
  if (v && !z.uuid().safeParse(v).success)
    throw new AppError("invalid_input", 400, "游标无效。");
  return v;
}

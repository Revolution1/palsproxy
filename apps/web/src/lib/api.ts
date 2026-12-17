import {
  apiErrorSchema,
  z,
  type FieldIssue,
  type IncompatibleNodes,
  type ResponseSchema,
} from "@palsproxy/contracts";
export class ApiError extends Error {
  public code: string;
  public fields: FieldIssue[];
  public requestId: string | undefined;
  public readonly status: number | undefined;
  public readonly incompatible?: IncompatibleNodes;
  public readonly upstreamStatus?: number;
  constructor(
    code: string,
    message: string,
    fields: FieldIssue[] = [],
    requestId?: string,
    status?: number,
    incompatible?: IncompatibleNodes,
    upstreamStatus?: number,
  ) {
    super(message);
    this.code = code;
    this.fields = fields;
    this.incompatible = incompatible;
    this.upstreamStatus = upstreamStatus;
    this.status = status;
    this.requestId = z.uuid().safeParse(requestId).data;
  }
}
export function isUnconfirmedMutation(error: unknown) {
  return (
    error instanceof ApiError &&
    [
      "network_error",
      "request_timeout",
      "request_canceled",
      "invalid_response",
      "request_failed",
      "internal_error",
    ].includes(error.code)
  );
}
export async function api<T>(
  path: string,
  schema: ResponseSchema<T>,
  options: RequestInit & { timeoutMs?: number } = {},
  initial?: Promise<Response | null>,
): Promise<T> {
  const { timeoutMs = 15000, ...request } = options;
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
  const started = performance.now();
  function transportError(error: unknown, requestId?: string) {
    const reason = signal.aborted ? signal.reason : error;
    const code = reason instanceof DOMException && reason.name === "TimeoutError"
      ? "request_timeout"
      : signal.aborted || (reason instanceof DOMException && reason.name === "AbortError")
        ? "request_canceled"
        : "network_error";
    // Keep only the latest local timing per category. Never include paths or payloads.
    const resource = /^\/api\/v1\/(subscriptions|sources|recipes|auth)\//.exec(path)?.[1] ?? "other";
    const name = "palsproxy:" + resource + ":" + code;
    performance.clearMeasures(name);
    performance.measure(name, { start: started });
    return new ApiError(code, code, [], requestId);
  }
  let response: Response;
  try {
    response = (await initial) ?? await fetch(path, {
      ...request,
      signal,
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
    });
  } catch (error) {
    throw transportError(error);
  }
  const requestId = z
    .uuid()
    .safeParse(response.headers.get("X-Request-Id")).data;
  let data: unknown;
  try {
    data = await response.json();
  } catch (error) {
    if (signal.aborted || error instanceof DOMException || error instanceof TypeError)
      throw transportError(error, requestId);
    throw new ApiError(
      "invalid_response",
      "实例没有返回有效响应，请检查 API 服务。",
      [],
      requestId,
      response.status,
    );
  }
  if (!response.ok) {
    const error = apiErrorSchema.safeParse(data);
    throw new ApiError(
      error.success ? error.data.error.code : "request_failed",
      error.success ? error.data.error.message : "请求未完成。",
      error.success ? (error.data.error.fields ?? []) : [],
      (error.success
        ? z.uuid().safeParse(error.data.request_id).data
        : undefined) ?? requestId,
      response.status,
      error.success ? error.data.error.incompatible : undefined,
      error.success ? error.data.error.upstream_status : undefined,
    );
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success)
    throw new ApiError(
      "invalid_response",
      "实例返回的数据不完整，请检查服务版本。",
      [],
      requestId,
    );
  return parsed.data;
}

import type { FieldIssue } from "@palsproxy/contracts";
export class AppError extends Error {
  code: string;
  status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 503;
  retryable: boolean;
  fields?: FieldIssue[];
  constructor(
    code: string,
    status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 503,
    message: string,
    retryable = false,
    fields?: FieldIssue[],
  ) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryable = retryable;
    this.fields = fields;
  }
}

export function historyRangeTooLarge() {
  return new AppError(
    "traffic_range_too_large",
    409,
    "监控数据量过大，请缩短查询时间范围。",
  );
}

/** Normalize only known database budget constraints; never expose raw SQL details. */
export function usageConstraintError(error: unknown): AppError | undefined {
  if(String(error).includes("subscription_node_full"))return new AppError("subscription_node_full",409,"自建节点的独立凭证或端口已用完。");
  for (const code of ["usage_content_limit", "usage_resource_limit"] as const)
    if (String(error).includes(code)) return new AppError(code,409,
      code === "usage_content_limit" ? "站点内容存储预算已达到上限。" : "已达到当前成员的资源数量上限。");
  return undefined;
}

export function governanceConstraintError(error:unknown):AppError|undefined {
 const message=String(error);
 if(message.includes("source_quarantined"))return new AppError("source_quarantined",409,"来源已被管理员隔离，暂不能恢复刷新或分发。");
 if(message.includes("source_governance_review_required"))return new AppError("source_governance_review_required",409,"请先恢复刷新并完成新的同步，再确认恢复分发。");
 return undefined;
}

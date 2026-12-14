import { HelpTip } from "../../components/help-tip";
import { useTranslation } from "react-i18next";
import type { ReactNode } from "react";
import { Button } from "../../components/ui/button";
import { Skeleton, type LoadingLayout } from "../../components/ui/common";
import { ApiError } from "../../lib/api";
import { errorKey, formatErrorCode } from "../../i18n";
export function Feedback({
  error,
  pending,
  success = false,
  messageVisibleElsewhere = false,
}: {
  error: unknown;
  pending?: boolean;
  success?: boolean;
  messageVisibleElsewhere?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <>
      {error ? (
        <div role="alert" data-slot="field-error" className="space-y-1">
          {!messageVisibleElsewhere && <p>{error instanceof ApiError && error.upstreamStatus !== undefined
            ? formatErrorCode(`source_http_${error.upstreamStatus}`)
            : t(errorKey(error))}</p>}
          {error instanceof ApiError && error.requestId && (
            <p className="text-xs text-muted-foreground">
              {t("requestReference.label")}{" "}
              <code className="select-all break-all">{error.requestId}</code>
              <span className="mt-1 block">{t("requestReference.hint")}</span>
            </p>
          )}
        </div>
      ) : success ? (
        <p role="status">{t("circle.saved")}</p>
      ) : null}
      {pending && <p role="status">{t("common.working")}</p>}
    </>
  );
}
export function queryAccessDenied(query: { isError: boolean; error: unknown }): boolean {
  return (
    query.isError &&
    query.error instanceof ApiError &&
    ["authentication_required", "forbidden", "not_found"].includes(query.error.code)
  );
}

export function QueryView({
  layout,
  query,
  children,
}: {
  layout?: LoadingLayout;
  query: {
    isPending: boolean;
    isError: boolean;
    error: unknown;
    refetch: () => unknown;
    data?: unknown;
  };
  children: ReactNode;
}) {
  const { t } = useTranslation();
  if (query.isPending) return <Skeleton variant={layout} />;
  if (query.isError && (query.data === undefined || queryAccessDenied(query)))
    return (
      <div>
        <Feedback error={query.error} />
        <Button type="button" onClick={() => void query.refetch()}>
          {t("common.retry")}
        </Button>
      </div>
    );
  return (
    <>
      {query.isError && (
        <div className="mb-4">
          <Feedback error={query.error} />
          <Button
            type="button"
            variant="outline"
            onClick={() => void query.refetch()}
          >
            {t("common.retry")}
          </Button>
        </div>
      )}
      {children}
    </>
  );
}
export function Pager({
  cursor,
  next,
  onChange,
}: {
  cursor: string;
  next: string | null | undefined;
  onChange: (v: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex gap-2 mt-4">
      {cursor && (
        <Button type="button" variant="outline" onClick={() => onChange("")}>
          {t("circle.firstPage")}
        </Button>
      )}
      {next && (
        <Button type="button" variant="outline" onClick={() => onChange(next)}>
          {t("circle.nextPage")}
        </Button>
      )}
    </div>
  );
}

export function ExecutionIssue({ code }: { code: string }) {
  const { t } = useTranslation();
  return (
    <p className="text-sm">
      {formatErrorCode(code)}
      <HelpTip label={t("operations.error")}>{code}</HelpTip>
    </p>
  );
}

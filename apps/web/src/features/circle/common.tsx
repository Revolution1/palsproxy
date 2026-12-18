import { Link, useLocation, useNavigate } from "react-router-dom";
import { CircleCheck, CircleX, Clock3, RefreshCw } from "lucide-react";
import { HelpTip } from "../../components/help-tip";
import { useTranslation } from "react-i18next";
import type { ReactNode } from "react";
import { Button } from "../../components/ui/button";
import { Skeleton, type LoadingLayout } from "../../components/ui/common";
import { ApiError } from "../../lib/api";
import { errorKey, formatErrorCode } from "../../i18n";
export function GroupPickerEmpty() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      {t("circle.noActiveGroups")}
      <Button asChild variant="outline" size="sm">
        <Link to="/circle?tab=groups" target="_blank" rel="noopener noreferrer">
          {t("circle.groups")}
        </Link>
      </Button>
    </div>
  );
}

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
          {!messageVisibleElsewhere && (
            <p className="flex items-start gap-1.5 text-error">
              <CircleX aria-hidden className="mt-0.5 size-4" />
              <span>
                {error instanceof ApiError && error.upstreamStatus !== undefined
                  ? formatErrorCode(`source_http_${error.upstreamStatus}`)
                  : t(errorKey(error))}
              </span>
            </p>
          )}
          {error instanceof ApiError && error.requestId && (
            <p className="text-xs text-muted-foreground">
              {t("requestReference.label")}{" "}
              <code className="select-all break-all">{error.requestId}</code>
              <span className="mt-1 block">{t("requestReference.hint")}</span>
            </p>
          )}
        </div>
      ) : success ? (
        <p role="status" className="flex items-center gap-1.5 text-success">
          <CircleCheck aria-hidden className="size-4" />
          {t("circle.saved")}
        </p>
      ) : null}
      {pending && (
        <p role="status" className="flex items-center gap-1.5 text-info">
          <Clock3 aria-hidden className="size-4" />
          {t("common.working")}
        </p>
      )}
    </>
  );
}
export function queryAccessDenied(query: {
  isError: boolean;
  error: unknown;
}): boolean {
  return (
    query.isError &&
    query.error instanceof ApiError &&
    ["authentication_required", "forbidden", "not_found"].includes(
      query.error.code,
    )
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
  const showContent =
    !query.isError || (query.data !== undefined && !queryAccessDenied(query));
  return (
    <>
      {query.isError && (
        <div className={showContent ? "mb-4" : undefined}>
          <Feedback error={query.error} />
          <Button
            type="button"
            className="mt-2"
            variant="recovery"
            onClick={() => void query.refetch()}
          >
            <RefreshCw aria-hidden />
            {t("common.retry")}
          </Button>
        </div>
      )}
      {showContent && children}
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
  const location = useLocation();
  const navigate = useNavigate();
  if (!cursor && !next) return null;
  return (
    <div className="flex flex-wrap justify-end gap-2 mt-4">
      {cursor && location.state?.pageCursor === cursor && (
        <Button type="button" variant="outline" onClick={() => navigate(-1)}>
          {t("circle.previousPage")}
        </Button>
      )}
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

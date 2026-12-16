import { usePageTrail } from "./page-trail";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";
export function ResourcePage({
  title,
  titleContent,
  titleMeta,
  parentTitle,
  description,
  backTo,
  backLabel,
  onBack,
  children,
  action,
  className = "",
}: {
  title: string;
  titleContent?: ReactNode;
  titleMeta?: ReactNode;
  parentTitle?: string;
  description: string;
  backTo: string;
  backLabel?: string;
  onBack?: () => void;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const { t } = useTranslation();
  usePageTrail({ title, backTo, parentTitle, onBack });
  const label = backLabel ?? t("shell.back");
  return (
    <section className={"resource-page " + className}>
      <div className="page-heading">
        <div className="flex min-w-0 items-start gap-2">
          {onBack ? (
            <Button
              variant="ghost"
              size="icon"
              title={label}
              aria-label={label}
              onClick={onBack}
            >
              <ArrowLeft aria-hidden />
            </Button>
          ) : (
            <Button asChild variant="ghost" size="icon">
              <Link to={backTo} title={label} aria-label={label}>
                <ArrowLeft aria-hidden />
              </Link>
            </Button>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className={titleContent ? "min-w-0 max-w-full" : undefined}>
                {titleContent ?? title}
              </h1>
              {titleMeta}
            </div>
            {description && <p>{description}</p>}
          </div>
        </div>
        {action}
      </div>
      <div className="resource-page-body">{children}</div>
    </section>
  );
}

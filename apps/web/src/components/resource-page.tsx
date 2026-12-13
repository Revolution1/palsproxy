import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";
export function ResourcePage({
  title,
  titleMeta,
  description,
  backTo,
  backLabel,
  onBack,
  children,
  action,
  className = "",
}: {
  title: string;
  titleMeta?: ReactNode;
  description: string;
  backTo: string;
  backLabel?: string;
  onBack?: () => void;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <section className={"resource-page " + className}>
      {onBack ? (
        <Button variant="ghost" className="mb-2 -ml-3" onClick={onBack}>
          <ArrowLeft size={16} />
          {backLabel ?? t("shell.back")}
        </Button>
      ) : (
        <Button asChild variant="ghost" className="mb-2 -ml-3">
          <Link to={backTo}>
            <ArrowLeft size={16} />
            {backLabel ?? t("shell.back")}
          </Link>
        </Button>
      )}
      <div className="page-heading">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1>{title}</h1>
            {titleMeta}
          </div>
          {description && <p>{description}</p>}
        </div>
        {action}
      </div>
      <div className="resource-page-body">{children}</div>
    </section>
  );
}

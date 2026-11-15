import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";
export function ResourcePage({
  title,
  description,
  backTo,
  backLabel,
  onBack,
  children,
  action,
  className = "",
}: {
  title: string;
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
        <Button variant="ghost" className="mb-5 -ml-3" onClick={onBack}>
          <ArrowLeft size={16} />
          {backLabel ?? t("shell.back")}
        </Button>
      ) : (
        <Button asChild variant="ghost" className="mb-5 -ml-3">
          <Link to={backTo}>
            <ArrowLeft size={16} />
            {backLabel ?? t("shell.back")}
          </Link>
        </Button>
      )}
      <div className="page-heading">
        <div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        {action}
      </div>
      <div className="resource-page-body">{children}</div>
    </section>
  );
}

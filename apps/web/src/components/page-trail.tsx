import { createContext, useContext, useLayoutEffect, useRef } from "react";
import { ChevronRight } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";

export type PageTrail = {
  pathname: string;
  title: string;
  backTo: string;
  parentTitle?: string;
  onBack?: () => void;
};

export const PageTrailContext = createContext<
  ((page: PageTrail | null) => void) | null
>(null);

// Use the same authorized resource and return destination as the page heading.
export function usePageTrail({
  title,
  backTo,
  parentTitle,
  onBack,
}: Omit<PageTrail, "pathname">) {
  const register = useContext(PageTrailContext);
  const { pathname } = useLocation();
  const back = useRef(onBack);
  useLayoutEffect(() => {
    back.current = onBack;
  }, [onBack]);
  const customBack = !!onBack;
  useLayoutEffect(() => {
    if (!register) return;
    register({
      pathname,
      title,
      backTo,
      parentTitle,
      onBack: customBack ? () => back.current?.() : undefined,
    });
    return () => register(null);
  }, [register, pathname, title, backTo, parentTitle, customBack]);
}

type Crumb = { label: string; to?: string; onBack?: () => void };

export function PageBreadcrumbs({
  site,
  section,
  page,
  admin,
}: {
  site: string;
  section: Crumb;
  page?: PageTrail;
  admin: boolean;
}) {
  const { t } = useTranslation();
  const crumbs: Crumb[] = [{ label: site, to: "/subscriptions" }];
  if (admin && section.to !== "/admin")
    crumbs.push({ label: t("circle.admin"), to: "/admin" });
  if (page && section.to) {
    const parent = {
      label: page.parentTitle ?? section.label,
      to: page.backTo,
      onBack: page.onBack,
    };
    if (page.parentTitle) crumbs.push(section);
    crumbs.push(parent, { label: page.title });
  } else {
    crumbs.push(section);
  }
  const title = crumbs
    .map((crumb) => crumb.label)
    .reverse()
    .join(" · ");
  useLayoutEffect(() => {
    const previous = document.title;
    document.title = title;
    return () => {
      document.title = previous;
    };
  }, [title]);

  return (
    <nav aria-label={t("shell.breadcrumb")} className="min-w-0">
      <ol className="page-breadcrumbs flex min-w-0 items-center">
        {crumbs.map(({ label, to, onBack }, index) => {
          const current = index === crumbs.length - 1;
          return (
            <li key={index} className="flex min-w-0 items-center">
              {index > 0 && (
                <ChevronRight size={14} className="mx-2 shrink-0" aria-hidden />
              )}
              {current || !to ? (
                <span
                  aria-current="page"
                  className="truncate font-semibold"
                  title={label}
                >
                  {label}
                </span>
              ) : (
                <Link
                  className="max-w-56 truncate text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                  title={label}
                  to={to}
                  onClick={
                    onBack
                      ? (event) => {
                          if (
                            event.button ||
                            event.metaKey ||
                            event.ctrlKey ||
                            event.altKey ||
                            event.shiftKey
                          )
                            return;
                          event.preventDefault();
                          onBack();
                        }
                      : undefined
                  }
                >
                  {label}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

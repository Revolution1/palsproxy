import { useTranslation } from "react-i18next";
import { Component, type ReactNode } from "react";
import { Button } from "./ui/button";
export class PageBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed) return <Failure />;
    return this.props.children;
  }
}

function Failure() {
  const { t } = useTranslation();
  return (
    <section className="panel" role="alert">
      <h2>{t("common.pageFailed")}</h2>
      <p>{t("common.pageFailedHint")}</p>
      <Button onClick={() => window.location.reload()}>
        {t("common.reload")}
      </Button>
    </section>
  );
}

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { SelectField } from "../../components/fields";
import { formatNumber } from "../../i18n";

export function useNodeSearch(size = 8) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("");
  const [page, setPage] = useState(0);
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  function matches(sourceId: string, text: string) {
    if (source && source !== sourceId) return false;
    const haystack = text.toLowerCase();
    return terms.every((term) => haystack.includes(term));
  }
  function filters(
    sources: Map<string, string>,
    placeholder = t("nodeTools.search"),
  ) {
    return (
      <div className="flex min-w-0 flex-wrap gap-2">
        <Input
          type="search"
          aria-label={placeholder}
          placeholder={placeholder}
          className="min-w-0 flex-[2_1_13rem]"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
        />
        {sources.size > 1 && (
          <div className="min-w-0 flex-[1_1_9rem]">
            <SelectField
              aria-label={t("nodeTools.filter")}
              value={source || "all"}
              onChange={(e) => {
                setSource(e.target.value === "all" ? "" : e.target.value);
                setPage(0);
              }}
            >
              <option value="all">{t("picker.sources")}</option>
              {[...sources].map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </SelectField>
          </div>
        )}
      </div>
    );
  }
  function paginate<T>(rows: T[]) {
    const last = Math.max(0, Math.ceil(rows.length / size) - 1);
    const current = Math.min(page, last);
    const start = current * size;
    return {
      visible: rows.slice(start, start + size),
      controls: (
        <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
          <span aria-live="polite">
            {rows.length
              ? t("nodeTools.range", {
                  first: formatNumber(start + 1),
                  last: formatNumber(Math.min(rows.length, start + size)),
                  total: formatNumber(rows.length),
                })
              : t("picker.none")}
          </span>
          {last > 0 && (
            <div className="flex gap-1">
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={!current}
                onClick={() => setPage(current - 1)}
              >
                {t("picker.prev")}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={current === last}
                onClick={() => setPage(current + 1)}
              >
                {t("picker.next")}
              </Button>
            </div>
          )}
        </div>
      ),
    };
  }
  return { matches, filters, paginate, setPage };
}

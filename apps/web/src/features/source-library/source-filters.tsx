import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  FilterSearch,
  FilterSelect,
  ListFilters,
} from "../../components/list-filters";

export function SourceFilters({
  name,
  view,
  onName,
  onView,
  onClear,
  disabled,
  children,
}: {
  name: string;
  view: string;
  onName: (name: string) => void;
  onView: (view: string) => void;
  onClear?: () => void;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <ListFilters onClear={disabled ? undefined : onClear}>
      <FilterSearch
        label={t("listFilters.sourceName")}
        aria-label={t("sourceLibrary.search")}
        value={name}
        onChange={(event) => onName(event.target.value)}
        maxLength={80}
        disabled={disabled}
      />
      <FilterSelect
        label={t("listFilters.owner")}
        value={view}
        disabled={disabled}
        onChange={(event) => onView(event.target.value)}
      >
        {["all", "mine", "friends"].map((value) => (
          <option key={value} value={value}>
            {t("sourceLibrary." + value)}
          </option>
        ))}
      </FilterSelect>
      {children}
    </ListFilters>
  );
}

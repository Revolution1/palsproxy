import { useId, type ComponentProps, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "cn";
import { SelectField } from "./fields";
import { HelpTip } from "./help-tip";
import { Label } from "./ui/label";
import { UrlSearchInput } from "./url-search-input";
import { Button } from "./ui/button";

export function ListFilters({
  children,
  onClear,
  compact = false,
  className,
}: {
  children: ReactNode;
  compact?: boolean;
  onClear?: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="group"
      aria-label={t("listFilters.title")}
      className={cn(
        "grid min-w-0 grid-cols-2 items-end gap-3 border-b pb-4 sm:flex sm:flex-wrap",
        compact && "sm:[&>div>label]:sr-only",
        className,
      )}
    >
      {children}
      {onClear && (
        <Button type="button" variant="ghost" onClick={onClear}>
          {t("circle.clearFilters")}
        </Button>
      )}
    </div>
  );
}

export function FilterSelect({
  label,
  help,
  className,
  ...props
}: ComponentProps<typeof SelectField> & { label: string; help?: string }) {
  const id = useId();
  const fieldLabel = (
    <Label className="text-muted-foreground" htmlFor={id}>
      {label}
    </Label>
  );
  return (
    <div className={cn("grid min-w-0 gap-2 sm:w-44", className)}>
      {help ? (
        <div className="flex h-3.5 items-center pointer-coarse:h-9">
          {fieldLabel}
          <HelpTip label={label}>{help}</HelpTip>
        </div>
      ) : (
        fieldLabel
      )}
      <SelectField id={id} {...props} />
    </div>
  );
}

export function FilterSearch({
  label,
  className,
  ...props
}: ComponentProps<typeof UrlSearchInput> & { label: string }) {
  const id = useId();
  const { t } = useTranslation();
  return (
    <div
      className={cn(
        "grid min-w-0 gap-2 sm:max-w-sm sm:flex-[1_1_14rem]",
        className,
      )}
    >
      <Label className="text-muted-foreground" htmlFor={id}>
        {label}
      </Label>
      <UrlSearchInput
        id={id}
        placeholder={t("listFilters.search")}
        {...props}
      />
    </div>
  );
}

import type { UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Label } from "../../components/ui/label";
import { Input } from "../../components/ui/input";
import { Textarea } from "../../components/ui/textarea";
export type DNSAddressValues = { ipv4: string; ipv6: string; ttl: string };
export const splitDNSAddresses = (value: string) =>
  value.split(/[\s,]+/).filter(Boolean);
export function DNSAddressFields({
  form,
  disabled,
  prefix,
}: {
  form: UseFormReturn<DNSAddressValues>;
  disabled: boolean;
  prefix: string;
}) {
  const { t } = useTranslation();
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {t("dnsPreview.addressHint")}
      </p>
      {(["ipv4", "ipv6"] as const).map((key) => (
        <div key={key} className="flex flex-col gap-2">
          <Label htmlFor={`${prefix}-${key}`}>
            {key === "ipv4" ? "IPv4 · A" : "IPv6 · AAAA"}
          </Label>
          <Textarea
            id={`${prefix}-${key}`}
            maxLength={1024}
            disabled={disabled}
            {...form.register(key)}
            aria-describedby={`${prefix}-help`}
          />
        </div>
      ))}
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${prefix}-ttl`}>{t("dnsPreview.ttl")}</Label>
        <Input
          id={`${prefix}-ttl`}
          type="number"
          min={1}
          max={86400}
          disabled={disabled}
          {...form.register("ttl")}
          aria-describedby={`${prefix}-help`}
        />
      </div>
      <p id={`${prefix}-help`} className="text-xs text-muted-foreground">
        {t("dnsPreview.validationHint")}
      </p>
    </>
  );
}

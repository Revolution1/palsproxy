import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Label } from "./ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";

/** Transport protection is distinct from VMess payload encryption. */
export function TransportSecurityField({
  plaintext,
  onChange,
  disabled = false,
}: {
  plaintext: boolean;
  onChange: (plaintext: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId(),
    { t } = useTranslation();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{t("reality.security")}</Label>
      <Select
        value={plaintext ? "none" : "tls"}
        disabled={disabled}
        onValueChange={(value) => {
          if (value === "none" || value === "tls") onChange(value === "none");
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="tls">TLS</SelectItem>
          <SelectItem value="none">{t("reality.noTLS")}</SelectItem>
        </SelectContent>
      </Select>
      {plaintext && (
        <p className="text-sm text-muted-foreground">
          {t("reality.noTLSHint")}
        </p>
      )}
    </div>
  );
}

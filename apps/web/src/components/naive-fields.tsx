import { useTranslation } from "react-i18next";
import { useId } from "react";
import { Checkbox } from "./ui/checkbox";
import { Label } from "./ui/label";

export function NaiveFields({ quic, udp, disabled, onChange, onUDPChange }: {
  quic?: boolean;
  udp?: boolean;
  disabled?: boolean;
  onChange: (quic: boolean) => void;
  onUDPChange: (udp: boolean) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  return <div className="space-y-2">
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={quic ?? false} disabled={disabled} onCheckedChange={(checked) => onChange(checked === true)} />
      <Label htmlFor={id} className="m-0!">{t("naive.http3")}</Label>
    </div>
    <div className="flex items-center gap-2">
      <Checkbox id={id + "-udp"} checked={udp ?? false} disabled={disabled} onCheckedChange={(checked) => onUDPChange(checked === true)} />
      <Label htmlFor={id + "-udp"} className="m-0!">{t("naive.udp")}</Label>
    </div>
    <p className="text-sm text-muted-foreground">{t("naive.hint")}</p>
  </div>;
}

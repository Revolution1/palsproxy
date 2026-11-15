import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { z } from "@palsproxy/contracts";
import {
  tuicCongestionSchema,
  tuicRelayModeSchema,
} from "@palsproxy/contracts";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { HelpTip } from "./help-tip";
import { FieldError } from "./form-feedback";

type Options = {
  congestion_control: z.infer<typeof tuicCongestionSchema>;
  alpn?: string[];
  udp_relay_mode?: z.infer<typeof tuicRelayModeSchema>;
};
export function TuicFields({
  value,
  onChange,
  disabled,
  errors = {},
}: {
  value: Options;
  onChange: (value: Options) => void;
  disabled?: boolean;
  errors?: Record<string, unknown>;
}) {
  const { t } = useTranslation(),
    id = useId();
  const [alpn, setALPN] = useState(() => value.alpn?.join(", ") ?? "h3");
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="grid gap-2">
        <Label htmlFor={id + "-congestion"}>{t("quicNode.congestion")}</Label>
        <Select
          value={value.congestion_control}
          disabled={disabled}
          onValueChange={(raw) => {
            const parsed = tuicCongestionSchema.safeParse(raw);
            if (parsed.success)
              onChange({ ...value, congestion_control: parsed.data });
          }}
        >
          <SelectTrigger className="w-full" id={id + "-congestion"}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="cubic">CUBIC</SelectItem>
            <SelectItem value="new_reno">New Reno</SelectItem>
            <SelectItem value="bbr">BBR</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-2">
        <div className="flex items-center gap-1">
          <Label htmlFor={id + "-relay"}>{t("tuic.relay")}</Label>
          <HelpTip label={t("tuic.relay")}>{t("tuic.relayHint")}</HelpTip>
        </div>
        <Select
          value={value.udp_relay_mode ?? "native"}
          disabled={disabled}
          onValueChange={(raw) => {
            const parsed = tuicRelayModeSchema.safeParse(raw);
            if (parsed.success)
              onChange({ ...value, udp_relay_mode: parsed.data });
          }}
        >
          <SelectTrigger className="w-full" id={id + "-relay"}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="native">{t("tuic.native")}</SelectItem>
            <SelectItem value="quic">{t("tuic.quic")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-2 sm:col-span-2">
        <Label htmlFor={id + "-alpn"}>ALPN</Label>
        <Input
          id={id + "-alpn"}
          value={alpn}
          disabled={disabled}
          maxLength={4095}
          aria-invalid={!!errors.alpn}
          aria-describedby={
            id + "-alpn-hint" + (errors.alpn ? " " + id + "-alpn-error" : "")
          }
          onChange={(e) => {
            setALPN(e.target.value);
            onChange({
              ...value,
              alpn: e.target.value
                .split(",")
                .map((p) => p.trim())
                .filter(Boolean),
            });
          }}
        />
        <p className="text-sm text-muted-foreground" id={id + "-alpn-hint"}>
          {t("tuic.alpnHint")}
        </p>
        <FieldError invalid={errors.alpn} id={id + "-alpn-error"} />
      </div>
    </div>
  );
}

import {useId} from "react";
import {useTranslation} from "react-i18next";
import {Input} from "./ui/input";
import {Label} from "./ui/label";

type Bandwidth = {upload: number; download: number};

export function BandwidthFields({value,onChange,disabled=false}: {
  value: Bandwidth;
  onChange: (value: Bandwidth) => void;
  disabled?: boolean;
}) {
  const id=useId();
  const {t}=useTranslation();
  return <div className="grid gap-4 sm:grid-cols-2">
    {(["upload","download"] as const).map(direction=><div key={direction} className="grid gap-2">
      <Label htmlFor={id+direction}>{t("quicNode."+direction)}</Label>
      <Input id={id+direction} type="number" min={16384/125000} max="1000000" step="any" required disabled={disabled} value={value[direction]} onChange={event=>onChange({...value,[direction]:Number(event.target.value)})}/>
    </div>)}
  </div>;
}

import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
  type AriaAttributes,
} from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { Checkbox } from "./ui/checkbox";
export function SelectField({
  children,
  value,
  defaultValue,
  onChange,
  name,
  disabled,
  required,
  className,
  "aria-label": label,
  "aria-invalid": invalid,
  "aria-describedby": describedBy,
  id,
}: {
  children: ReactNode;
  value?: string;
  defaultValue?: string;
  onChange?: (event: { target: { value: string } }) => void;
  name?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-invalid"?: AriaAttributes["aria-invalid"];
  "aria-describedby"?: string;
  id?: string;
}) {
  const options = Children.toArray(children).filter(
    isValidElement,
  ) as ReactElement<{
    value?: string;
    children: ReactNode;
    disabled?: boolean;
  }>[];
  return (
    <Select
      name={name}
      value={value}
      defaultValue={
        defaultValue ??
        (options[0]
          ? String(options[0].props.value ?? options[0].props.children)
          : undefined)
      }
      onValueChange={(v) => onChange?.({ target: { value: v } })}
      disabled={disabled}
      required={required}
    >
      <SelectTrigger id={id} aria-label={label} aria-invalid={invalid} aria-describedby={describedBy} className={`w-full ${className ?? ""}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper">
        {options.map((o, i) => (
          <SelectItem
            key={i}
            value={String(o.props.value ?? o.props.children)}
            disabled={o.props.disabled}
          >
            {o.props.children}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
export function CheckField({
  checked,
  defaultChecked,
  onChange,
  ...props
}: {
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (e: { target: { checked: boolean } }) => void;
  name?: string;
  disabled?: boolean;
  required?: boolean;
  "aria-label"?: string;
}) {
  return (
    <Checkbox
      checked={checked}
      defaultChecked={defaultChecked}
      onCheckedChange={(v) => onChange?.({ target: { checked: v === true } })}
      {...props}
    />
  );
}

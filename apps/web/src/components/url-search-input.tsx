import { useEffect, useRef, useState, type ComponentProps } from "react";
import { useNavigationType } from "react-router-dom";
import { Input } from "./ui/input";

type Props = Omit<ComponentProps<typeof Input>, "value" | "defaultValue"> & {
  value: string;
};

/** Keep a URL-backed text filter responsive while its navigation commits. */
export function UrlSearchInput({ value, onChange, ...props }: Props) {
  const navigationType = useNavigationType();
  const [draft, setDraft] = useState(value);
  const pending = useRef<string | null>(null);
  useEffect(() => {
    // Older route renders must not overwrite characters typed since navigation.
    // Explicit browser history restores its filter, including an empty value.
    if (navigationType === "POP" || pending.current === null || value === pending.current) {
      pending.current = null;
      setDraft(value);
    }
  }, [value, navigationType]);
  return <Input {...props} value={draft} onChange={event => {
    pending.current = event.target.value;
    setDraft(event.target.value);
    onChange?.(event);
  }} />;
}

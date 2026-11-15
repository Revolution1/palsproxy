import { z } from "zod";
export const transportPathSchema = z
  .string()
  .max(2048)
  .refine((value) => {
    if (/%(?![0-9a-fA-F]{2})/.test(value)) return false;
    if (
      !value.startsWith("/") ||
      value.startsWith("//") ||
      /[\r\n\t #]/.test(value)
    )
      return false;
    try {
      const u = new URL(value, "https://transport.invalid");
      return !u.searchParams.has("ed");
    } catch {
      return false;
    }
  });
export const transportHostSchema = z
  .string()
  .max(253)
  .refine((value) => {
    if (value === "") return true;
    if (value.includes("\\")) return false;
    if (/[\r\n\t /?#@]/.test(value)) return false;
    try {
      const u = new URL("https://" + value);
      return !!u.hostname && !u.username && !u.password;
    } catch {
      return false;
    }
  });

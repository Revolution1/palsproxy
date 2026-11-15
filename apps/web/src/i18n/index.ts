import {setSiteTimezone,siteDateTimeFormat} from "../lib/date-time";
export {siteDateTimeFormat} from "../lib/date-time";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { zhCN } from "./zh-CN";
import { en } from "./en";
export const supportedLanguages = ["zh-CN", "en"] as const;
export function normalizeLanguage(
  value: string | undefined,
): "zh-CN" | "en" | undefined {
  if (!value) return;
  const v = value.toLowerCase();
  if (v === "en" || v.startsWith("en-")) return "en";
  if (v === "zh" || v.startsWith("zh-")) return "zh-CN";
}
let saved: string | null = null;
try {
  saved = localStorage.getItem("palsproxy.language");
} catch {}
const language =
  normalizeLanguage(saved ?? undefined) ??
  navigator.languages.map(normalizeLanguage).find(Boolean) ??
  "zh-CN";
void i18n.use(initReactI18next).init({
  resources: { "zh-CN": { translation: zhCN }, en: { translation: en } },
  lng: language,
  fallbackLng: "zh-CN",
  supportedLngs: [...supportedLanguages],
  initAsync: false,
  interpolation: { escapeValue: false },
});
document.documentElement.lang = language;
i18n.on("languageChanged", (value) => {
  const lang = normalizeLanguage(value) ?? "zh-CN";
  document.documentElement.lang = lang;

});
export function applySitePreferences(language: "zh-CN" | "en", timezone: string) {
  setSiteTimezone(timezone);
  let preference: string | null = null;
  try {preference = localStorage.getItem("palsproxy.language");} catch {}
  const target = normalizeLanguage(preference ?? undefined) ?? language;
  void i18n.changeLanguage(target);
}
export function formatDate(value: number) {
  return siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value * 1000));
}
export function formatNumber(value: number) {
  return new Intl.NumberFormat(i18n.language).format(value);
}
export function errorKey(error: unknown) {
  const code =
    error && typeof error === "object" && "code" in error
      ? String(error.code)
      : typeof error === "string"
        ? error
        : "";
  return Object.prototype.hasOwnProperty.call(zhCN.errors, code)
    ? "errors." + code
    : "errors.generic";
}
export default i18n;

import {setSiteTimezone,siteDateTimeFormat} from "../lib/date-time";
export {siteDateTimeFormat} from "../lib/date-time";
import { startupHints } from "../lib/startup";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";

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
const preference = normalizeLanguage(saved ?? undefined);
const language =
  preference ??
  navigator.languages.map(normalizeLanguage).find(Boolean) ??
  "zh-CN";
const initialize = (lng: "en" | "zh-CN") => i18n.use(initReactI18next).use({
  type: "backend" as const,
  init() {},
  async read(lang: string, _namespace: string) {
    return lang === "en" ? (await import("./en")).en : (await import("./zh-CN")).zhCN;
  },
}).init({
  lng,
  fallbackLng: false,
  load: "currentOnly",
  supportedLngs: [...supportedLanguages],
  initAsync: false,
  interpolation: { escapeValue: false },
});
document.documentElement.lang = language;
export const languageReady = !preference && startupHints
  ? startupHints.then(hints => initialize(hints?.language ?? language))
  : initialize(language);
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
  return Object.prototype.hasOwnProperty.call(i18n.getResourceBundle(i18n.language, "translation")?.errors ?? {}, code)
    ? "errors." + code
    : "errors.generic";
}
/** Source sync records may carry the HTTP status observed at the upstream. */
export function formatErrorCode(code: string) {
  const status = /^source_http_([1-5]\d{2})$/.exec(code)?.[1];
  if (!status) return i18n.t(errorKey(code));
  let reason = "errors.source_http_error";
  if (status === "401") reason = "sourceSync.authenticationRequired";
  else if (status === "403") reason = "sourceSync.downloadForbidden";
  else if (status === "429") reason = "errors.source_upstream_rate_limited";
  else if (status === "404" || status === "410") reason = "sourceSync.urlUnavailable";
  else if (status.startsWith("5")) reason = "sourceSync.upstreamServerError";
  return i18n.t("sourceSync.httpStatus", { status, reason: i18n.t(reason) });
}
export default i18n;

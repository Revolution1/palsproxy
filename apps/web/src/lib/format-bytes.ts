const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB", "ZiB", "YiB"];

// Only round for display. Counters from the API can exceed Number.MAX_SAFE_INTEGER.
export function formatBytes(bytes: string | number, locale: string) {
  let value = Number(bytes);
  let unit = 0;
  while (unit < units.length - 1 && Math.round(value * 100) >= 1024 * 100) {
    value /= 1024;
    unit++;
  }
  const formatted = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
  return formatted + " " + units[unit];
}

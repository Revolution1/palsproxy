/** Shared display timezone; stored timestamps and request bounds remain UTC. */
let siteTimezone: string | undefined;
export function setSiteTimezone(timezone: string | undefined) {
  siteTimezone = timezone;
}
export function siteDateTimeFormat(
  locales: Intl.LocalesArgument,
  options: Intl.DateTimeFormatOptions = {},
) {
  return new Intl.DateTimeFormat(locales, {
    ...options,
    timeZone: siteTimezone ?? options.timeZone,
  });
}

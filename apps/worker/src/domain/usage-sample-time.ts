// UTC nanosecond order preserves exact fractional boundaries without floating
// point time conversion. Usage timestamps are validated by the shared contract.
export const usageSampleOrder = (value: string) =>
  value.replace(
    /(?:\.(\d+))?Z$/,
    (_match, fraction: string | undefined) =>
      "." + (fraction ?? "").padEnd(9, "0") + "Z",
  );
// Default delivery is 300s. Allow 90s scheduling jitter; a missing 5-minute
// delivery remains a gap. This does not change the 90s presence freshness rule.
export const maxTrafficSampleGapSeconds = 390;

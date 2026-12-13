/**
 * Timezone conversion helpers for scheduling (Phase 5).
 * Converts a wall-clock `<input type="datetime-local">` value in an IANA
 * zone to a UTC instant using only `Intl` data — no external dependency.
 * Pure and unit-testable.
 */

/** Minutes east of UTC for `timeZone` at the given instant (DST-aware). */
function zoneOffsetMinutes(timeZone: string, instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - instant.getTime()) / 60_000);
}

/**
 * Interpret `localDateTime` ("YYYY-MM-DDTHH:mm"[:ss]) as wall time in
 * `timeZone` and return the corresponding UTC instant as ISO string.
 * Throws on malformed input or unknown zone.
 */
export function zonedTimeToUtcIso(localDateTime: string, timeZone: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(localDateTime);
  if (!match) throw new Error(`Invalid local datetime: ${localDateTime}`);
  const [, y, mo, d, h, mi, s] = match;
  const wanted = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s ?? 0));
  // Two-pass: first guess treats wall time as UTC, then correct by the
  // zone offset at that guess, then re-check (handles DST boundaries).
  const firstGuess = new Date(wanted);
  const offset1 = zoneOffsetMinutes(timeZone, firstGuess);
  const corrected = new Date(wanted - offset1 * 60_000);
  const offset2 = zoneOffsetMinutes(timeZone, corrected);
  const result = new Date(wanted - offset2 * 60_000);
  return result.toISOString();
}

/** Format a UTC ISOinstant as a `datetime-local` value in `timeZone`. */
export function utcIsoToZonedInputValue(utcIso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(utcIso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function supportedTimeZones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  if (typeof intl.supportedValuesOf === "function") {
    try {
      return intl.supportedValuesOf("timeZone");
    } catch {
      return ["UTC"];
    }
  }
  return ["UTC"];
}

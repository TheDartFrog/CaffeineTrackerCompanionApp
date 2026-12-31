function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatLocalDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function formatLocalTime(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/**
 * Rounds a Date to the closest 5-minute mark (handles midnight & year rollover).
 */
export function quantizeToFiveMinutes(now: Date = new Date()): {
  date: string;
  time: string;
} {
  const stepMs = 5 * 60 * 1000;
  const roundedMs = Math.round(now.getTime() / stepMs) * stepMs;
  const rounded = new Date(roundedMs);
  return {
    date: formatLocalDate(rounded),
    time: formatLocalTime(rounded),
  };
}

/**
 * Nudges an ISO date + HH:MM time by `deltaMinutes`, handling midnight/month/year boundaries.
 */
export function nudgeDateTime(
  dateStr: string,
  timeStr: string,
  deltaMinutes: number,
): { date: string; time: string } {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
  dt.setMinutes(dt.getMinutes() + deltaMinutes);
  return {
    date: formatLocalDate(dt),
    time: formatLocalTime(dt),
  };
}

export function parseLocalDateTime(dateStr: string, timeStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
}

const MONTH_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function formatFriendlyDate(isoDate: string, today: Date = new Date()): string {
  const todayIso = formatLocalDate(today);
  if (isoDate === todayIso) return "Today";

  const yest = new Date(today);
  yest.setDate(yest.getDate() - 1);
  if (isoDate === formatLocalDate(yest)) return "Yesterday";

  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return `${WEEKDAY_SHORT[dt.getDay()]}, ${pad2(d)} ${MONTH_SHORT[(m || 1) - 1]} ${y}`;
}

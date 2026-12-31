import type { DrinkCategory, DrinkEntry } from "../types";
import { formatLocalDate, parseLocalDateTime } from "./time";

export type RangePreset = "7d" | "30d" | "90d" | "all" | "custom" | `year:${number}`;

export interface DateBounds {
  startIso: string;
  endIso: string;
}

/**
 * Picks `currentYear` if available in `years`, otherwise the closest year
 * (preferring the most recent past year on an exact tie).
 */
export function pickClosestYear(
  years: number[],
  currentYear: number = new Date().getFullYear(),
): number | null {
  if (years.length === 0) return null;
  if (years.includes(currentYear)) return currentYear;

  let best = years[0];
  let bestDist = Math.abs(best - currentYear);
  for (let i = 1; i < years.length; i++) {
    const y = years[i];
    const dist = Math.abs(y - currentYear);
    if (dist < bestDist || (dist === bestDist && y < currentYear && best > currentYear)) {
      best = y;
      bestDist = dist;
    }
  }
  return best;
}

export function resolveDateBounds(
  entries: DrinkEntry[],
  preset: RangePreset,
  customStart: string,
  customEnd: string,
  now: Date = new Date(),
): DateBounds {
  const todayIso = formatLocalDate(now);

  if (preset.startsWith("year:")) {
    const year = Number(preset.slice(5));
    const endIso =
      year === now.getFullYear() ? todayIso : `${year}-12-31`;
    return { startIso: `${year}-01-01`, endIso };
  }

  if (preset === "7d" || preset === "30d" || preset === "90d") {
    const days = preset === "7d" ? 7 : preset === "30d" ? 30 : 90;
    const start = new Date(now);
    start.setDate(start.getDate() - (days - 1));
    return { startIso: formatLocalDate(start), endIso: todayIso };
  }

  if (preset === "custom") {
    const s = customStart || (entries[0]?.date ?? todayIso);
    const e = customEnd || todayIso;
    return s <= e ? { startIso: s, endIso: e } : { startIso: e, endIso: s };
  }

  // "all"
  const startIso = entries[0]?.date ?? todayIso;
  const lastDate = entries[entries.length - 1]?.date ?? todayIso;
  const endIso = lastDate > todayIso ? lastDate : todayIso;
  return { startIso, endIso };
}

export function filterEntries(
  entries: DrinkEntry[],
  bounds: DateBounds,
  categoryFilter: DrinkCategory | "All",
): DrinkEntry[] {
  return entries.filter((e) => {
    if (e.date < bounds.startIso || e.date > bounds.endIso) return false;
    if (categoryFilter !== "All" && e.category !== categoryFilter) return false;
    return true;
  });
}

export interface SummaryStats {
  totalEntries: number;
  totalCaffeineMg: number;
  totalVolumeMl: number;
  totalSugarG: number;
  activeDays: number;
  daysWithoutEntries: number;
  maxDrinksInOneDay: number;
  avgDrinksPerActiveDay: number;
  avgCaffeinePerActiveDay: number;
  categoryCounts: Record<DrinkCategory, number>;
}

export function computeSummaryStats(
  entries: DrinkEntry[],
  bounds: DateBounds,
): SummaryStats {
  let totalCaffeineMg = 0;
  let totalVolumeMl = 0;
  let totalSugarG = 0;
  const dayCounts = new Map<string, number>();
  const categoryCounts: Record<DrinkCategory, number> = {
    Coffee: 0,
    "Energy Drink": 0,
    Other: 0,
  };

  for (const e of entries) {
    if (e.caffeine !== null) totalCaffeineMg += e.caffeine;
    if (e.volume !== null) totalVolumeMl += e.volume;
    if (e.sugar !== null) totalSugarG += e.sugar;
    dayCounts.set(e.date, (dayCounts.get(e.date) ?? 0) + 1);
    categoryCounts[e.category] += 1;
  }

  const activeDays = dayCounts.size;
  let maxDrinksInOneDay = 0;
  for (const count of dayCounts.values()) {
    if (count > maxDrinksInOneDay) maxDrinksInOneDay = count;
  }

  const startDt = parseLocalDateTime(bounds.startIso, "00:00");
  const endDt = parseLocalDateTime(bounds.endIso, "00:00");
  const spanDays = Math.max(
    1,
    Math.round((endDt.getTime() - startDt.getTime()) / 86400000) + 1,
  );
  const daysWithoutEntries = Math.max(0, spanDays - activeDays);

  return {
    totalEntries: entries.length,
    totalCaffeineMg: Math.round(totalCaffeineMg),
    totalVolumeMl: Math.round(totalVolumeMl),
    totalSugarG: Math.round(totalSugarG * 10) / 10,
    activeDays,
    daysWithoutEntries,
    maxDrinksInOneDay,
    avgDrinksPerActiveDay: activeDays > 0 ? entries.length / activeDays : 0,
    avgCaffeinePerActiveDay: activeDays > 0 ? totalCaffeineMg / activeDays : 0,
    categoryCounts,
  };
}

export interface StackedBucket {
  label: string;
  key: string;
  coffee: number;
  energy: number;
  other: number;
  caffeineMg: number;
  volumeMl: number;
  sugarG: number;
}

const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

export function computeMonthlySeries(entries: DrinkEntry[]): StackedBucket[] {
  const map = new Map<string, StackedBucket>();
  const years = new Set(entries.map((e) => e.year));
  const multiYear = years.size > 1;

  for (const e of entries) {
    const ym = e.date.slice(0, 7); // YYYY-MM
    let bucket = map.get(ym);
    if (!bucket) {
      const mIdx = Number(ym.slice(5, 7)) - 1;
      const yShort = ym.slice(2, 4);
      bucket = {
        key: ym,
        label: multiYear ? `${MONTH_NAMES[mIdx]} '${yShort}` : MONTH_NAMES[mIdx],
        coffee: 0,
        energy: 0,
        other: 0,
        caffeineMg: 0,
        volumeMl: 0,
        sugarG: 0,
      };
      map.set(ym, bucket);
    }
    if (e.category === "Coffee") bucket.coffee += 1;
    else if (e.category === "Energy Drink") bucket.energy += 1;
    else bucket.other += 1;
    if (e.caffeine !== null) bucket.caffeineMg += e.caffeine;
    if (e.volume !== null) bucket.volumeMl += e.volume;
    if (e.sugar !== null) bucket.sugarG += e.sugar;
  }

  return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
}

export function computeHourlySeries(entries: DrinkEntry[]): StackedBucket[] {
  const buckets: StackedBucket[] = Array.from({ length: 24 }, (_, hour) => ({
    key: String(hour).padStart(2, "0"),
    label: String(hour).padStart(2, "0"),
    coffee: 0,
    energy: 0,
    other: 0,
    caffeineMg: 0,
    volumeMl: 0,
    sugarG: 0,
  }));

  for (const e of entries) {
    const hour = Number(e.time.slice(0, 2));
    if (hour >= 0 && hour <= 23) {
      const b = buckets[hour];
      if (e.category === "Coffee") b.coffee += 1;
      else if (e.category === "Energy Drink") b.energy += 1;
      else b.other += 1;
      if (e.caffeine !== null) b.caffeineMg += e.caffeine;
      if (e.volume !== null) b.volumeMl += e.volume;
      if (e.sugar !== null) b.sugarG += e.sugar;
    }
  }
  return buckets;
}

const WEEKDAYS_MON_FIRST = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function computeWeekdaySeries(entries: DrinkEntry[]): StackedBucket[] {
  const buckets: StackedBucket[] = WEEKDAYS_MON_FIRST.map((label, idx) => ({
    key: String(idx),
    label,
    coffee: 0,
    energy: 0,
    other: 0,
    caffeineMg: 0,
    volumeMl: 0,
    sugarG: 0,
  }));

  for (const e of entries) {
    const dt = parseLocalDateTime(e.date, "12:00");
    const monIdx = (dt.getDay() + 6) % 7;
    const b = buckets[monIdx];
    if (e.category === "Coffee") b.coffee += 1;
    else if (e.category === "Energy Drink") b.energy += 1;
    else b.other += 1;
    if (e.caffeine !== null) b.caffeineMg += e.caffeine;
    if (e.volume !== null) b.volumeMl += e.volume;
    if (e.sugar !== null) b.sugarG += e.sugar;
  }
  return buckets;
}

export interface RankedItem {
  label: string;
  count: number;
  caffeineMg: number;
}

export function computeTopBrands(entries: DrinkEntry[], limit = 10): RankedItem[] {
  const map = new Map<string, RankedItem>();
  for (const e of entries) {
    const brand = e.brand.trim();
    if (!brand || brand.toLowerCase() === "n/a") continue;
    const existing = map.get(brand);
    if (existing) {
      existing.count += 1;
      existing.caffeineMg += e.caffeine ?? 0;
    } else {
      map.set(brand, { label: brand, count: 1, caffeineMg: e.caffeine ?? 0 });
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

export function computeTopFlavours(entries: DrinkEntry[], limit = 10): RankedItem[] {
  const map = new Map<string, RankedItem>();
  for (const e of entries) {
    const label = e.flavour ? `${e.brand} — ${e.flavour}` : e.brand;
    if (!label.trim() || label.toLowerCase() === "n/a") continue;
    const existing = map.get(label);
    if (existing) {
      existing.count += 1;
      existing.caffeineMg += e.caffeine ?? 0;
    } else {
      map.set(label, { label, count: 1, caffeineMg: e.caffeine ?? 0 });
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

export interface DailyPoint {
  date: string;
  caffeineMg: number;
  rolling7Avg: number;
  drinks: number;
  latestHour: number | null;
}

export function computeDailyTrends(
  entries: DrinkEntry[],
  bounds: DateBounds,
): DailyPoint[] {
  const dayMap = new Map<
    string,
    { caffeineMg: number; drinks: number; latestHour: number | null }
  >();

  for (const e of entries) {
    const hh = Number(e.time.slice(0, 2));
    const mm = Number(e.time.slice(3, 5));
    const decHour = hh + mm / 60;
    const existing = dayMap.get(e.date);
    if (existing) {
      existing.caffeineMg += e.caffeine ?? 0;
      existing.drinks += 1;
      existing.latestHour =
        existing.latestHour === null
          ? decHour
          : Math.max(existing.latestHour, decHour);
    } else {
      dayMap.set(e.date, {
        caffeineMg: e.caffeine ?? 0,
        drinks: 1,
        latestHour: decHour,
      });
    }
  }

  const start = parseLocalDateTime(bounds.startIso, "00:00");
  const end = parseLocalDateTime(bounds.endIso, "00:00");
  const points: DailyPoint[] = [];
  const windowVals: number[] = [];

  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const iso = formatLocalDate(d);
    const info = dayMap.get(iso);
    const mg = info?.caffeineMg ?? 0;
    windowVals.push(mg);
    if (windowVals.length > 7) windowVals.shift();
    const avg = windowVals.reduce((acc, v) => acc + v, 0) / windowVals.length;
    points.push({
      date: iso,
      caffeineMg: Math.round(mg),
      rolling7Avg: Math.round(avg),
      drinks: info?.drinks ?? 0,
      latestHour: info?.latestHour ?? null,
    });
  }

  return points;
}

export interface ActiveCaffeinePoint {
  offsetHours: number;
  label: string;
  mg: number;
  isNow: boolean;
}

export interface ActiveCaffeineSummary {
  currentMg: number;
  bedtimeMg: number;
  bedtimeLabel: string;
  points: ActiveCaffeinePoint[];
}

/**
 * Computes estimated active caffeine in the body using a standard 5-hour half-life
 * over [now - 18h, now + 12h] in 30-minute increments.
 */
export function computeActiveCaffeineCurve(
  entries: DrinkEntry[],
  now: Date = new Date(),
  halfLifeHours = 5,
): ActiveCaffeineSummary {
  const nowMs = now.getTime();
  const windowStartMs = nowMs - 48 * 3600 * 1000;
  const relevant = entries
    .filter((e) => e.caffeine !== null && e.caffeine > 0)
    .map((e) => ({
      timeMs: parseLocalDateTime(e.date, e.time).getTime(),
      mg: e.caffeine as number,
    }))
    .filter((e) => e.timeMs >= windowStartMs && e.timeMs <= nowMs + 12 * 3600 * 1000);

  const calcAt = (targetMs: number): number => {
    let sum = 0;
    for (const item of relevant) {
      const diffHours = (targetMs - item.timeMs) / 3600000;
      if (diffHours < 0) continue;
      // Smooth ~25min absorption ramp followed by exponential decay
      const absorption = diffHours < 0.4 ? diffHours / 0.4 : 1;
      const decay = Math.pow(0.5, diffHours / halfLifeHours);
      sum += item.mg * absorption * decay;
    }
    return Math.round(sum);
  };

  const points: ActiveCaffeinePoint[] = [];
  for (let halfStep = -36; halfStep <= 24; halfStep += 1) {
    const offsetHours = halfStep * 0.5;
    const tMs = nowMs + offsetHours * 3600 * 1000;
    const dt = new Date(tMs);
    const label = `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
    points.push({
      offsetHours,
      label,
      mg: calcAt(tMs),
      isNow: halfStep === 0,
    });
  }

  // Compute tonight's 23:30 bedtime projection
  const bedtime = new Date(now);
  bedtime.setHours(23, 30, 0, 0);
  if (bedtime.getTime() < nowMs) {
    bedtime.setDate(bedtime.getDate() + 1);
  }

  return {
    currentMg: calcAt(nowMs),
    bedtimeMg: calcAt(bedtime.getTime()),
    bedtimeLabel: "23:30",
    points,
  };
}

import { useEffect, useMemo, useRef, useState } from "react";
import {
  computeActiveCaffeineCurve,
  computeDailyTrends,
  computeHourlySeries,
  computeMonthlySeries,
  computeSummaryStats,
  computeTopBrands,
  computeTopFlavours,
  computeWeekdaySeries,
  filterEntries,
  pickClosestYear,
  resolveDateBounds,
  type RangePreset,
} from "../lib/analytics";
import type { DrinkCategory, DrinkEntry } from "../types";
import {
  ActiveCaffeineChart,
  AreaLineChart,
  DailyHeatmap,
  DonutChart,
  HorizontalBarChart,
  LatestDrinkScatter,
  StackedBarChart,
} from "./Charts";

interface ExploreDataTabProps {
  entries: DrinkEntry[];
  years: number[];
  loading: boolean;
}

const CAT_FILTERS: Array<DrinkCategory | "All"> = [
  "All",
  "Coffee",
  "Energy Drink",
  "Other",
];

export function ExploreDataTab({ entries, years, loading }: ExploreDataTabProps) {
  const userPickedRangeRef = useRef(false);
  const [rangePreset, setRangePreset] = useState<RangePreset>(() => {
    const closest = pickClosestYear(years);
    return closest !== null ? `year:${closest}` : "all";
  });
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<DrinkCategory | "All">("All");

  // Once available years load from API, snap to the current/closest year if user hasn't picked one yet
  useEffect(() => {
    if (userPickedRangeRef.current) return;
    const closest = pickClosestYear(years);
    if (closest !== null) {
      setRangePreset(`year:${closest}`);
    }
  }, [years]);

  const selectRange = (preset: RangePreset) => {
    userPickedRangeRef.current = true;
    setRangePreset(preset);
  };

  const bounds = useMemo(
    () => resolveDateBounds(entries, rangePreset, customStart, customEnd),
    [entries, rangePreset, customStart, customEnd],
  );

  const filtered = useMemo(
    () => filterEntries(entries, bounds, categoryFilter),
    [entries, bounds, categoryFilter],
  );

  const stats = useMemo(
    () => computeSummaryStats(filtered, bounds),
    [filtered, bounds],
  );

  const monthly = useMemo(() => computeMonthlySeries(filtered), [filtered]);
  const hourly = useMemo(() => computeHourlySeries(filtered), [filtered]);
  const weekday = useMemo(() => computeWeekdaySeries(filtered), [filtered]);
  const topBrands = useMemo(() => computeTopBrands(filtered, 10), [filtered]);
  const topFlavours = useMemo(() => computeTopFlavours(filtered, 10), [filtered]);
  const dailyTrends = useMemo(
    () => computeDailyTrends(filtered, bounds),
    [filtered, bounds],
  );
  const activeCaffeine = useMemo(
    () => computeActiveCaffeineCurve(entries),
    [entries],
  );

  return (
    <div className="tab-container tab-container-wide">
      {/* Range & Category Filter Bar */}
      <section className="glass-card filter-bar">
        <div className="filter-group">
          <span className="mini-label">Time Range</span>
          <div className="pill-row">
            {(["7d", "30d", "90d"] as const).map((p) => (
              <button
                key={p}
                type="button"
                className={`filter-pill ${rangePreset === p ? "active" : ""}`}
                onClick={() => selectRange(p)}
              >
                {p.toUpperCase()}
              </button>
            ))}
            {years.map((y) => {
              const key: RangePreset = `year:${y}`;
              return (
                <button
                  key={y}
                  type="button"
                  className={`filter-pill ${rangePreset === key ? "active" : ""}`}
                  onClick={() => selectRange(key)}
                >
                  {y}
                </button>
              );
            })}
            <button
              type="button"
              className={`filter-pill ${rangePreset === "all" ? "active" : ""}`}
              onClick={() => selectRange("all")}
            >
              All Time
            </button>
            <button
              type="button"
              className={`filter-pill ${rangePreset === "custom" ? "active" : ""}`}
              onClick={() => {
                if (!customStart) setCustomStart(bounds.startIso);
                if (!customEnd) setCustomEnd(bounds.endIso);
                selectRange("custom");
              }}
            >
              Custom
            </button>
          </div>
        </div>

        {rangePreset === "custom" && (
          <div className="custom-dates">
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              aria-label="Start date"
            />
            <span className="muted-text">to</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              aria-label="End date"
            />
          </div>
        )}

        <div className="filter-group">
          <span className="mini-label">Category</span>
          <div className="pill-row">
            {CAT_FILTERS.map((c) => (
              <button
                key={c}
                type="button"
                className={`filter-pill ${categoryFilter === c ? "active" : ""}`}
                onClick={() => setCategoryFilter(c)}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="range-caption">
          Showing <strong>{filtered.length}</strong> entries from{" "}
          <code>{bounds.startIso}</code> to <code>{bounds.endIso}</code>
          {loading ? " · refreshing..." : ""}
        </div>
      </section>

      {/* KPI Scorecard Grid */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">Total Entries</span>
          <strong className="kpi-value">{stats.totalEntries.toLocaleString()}</strong>
          <span className="kpi-sub">{stats.avgDrinksPerActiveDay.toFixed(2)} / active day</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Total Caffeine</span>
          <strong className="kpi-value pink">{stats.totalCaffeineMg.toLocaleString()} mg</strong>
          <span className="kpi-sub">
            {Math.round(stats.avgCaffeinePerActiveDay)} mg / active day
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Total Volume</span>
          <strong className="kpi-value mint">
            {(stats.totalVolumeMl / 1000).toFixed(1)} L
          </strong>
          <span className="kpi-sub">{stats.totalVolumeMl.toLocaleString()} ml</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Active Days</span>
          <strong className="kpi-value">{stats.activeDays}</strong>
          <span className="kpi-sub">{stats.daysWithoutEntries} days without entries</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Max Drinks / Day</span>
          <strong className="kpi-value pink">{stats.maxDrinksInOneDay}</strong>
          <span className="kpi-sub">Single-day peak</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Total Sugar</span>
          <strong className="kpi-value">{stats.totalSugarG.toLocaleString()} g</strong>
          <span className="kpi-sub">Across selected range</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Active Caffeine Now</span>
          <strong className="kpi-value mint">{activeCaffeine.currentMg} mg</strong>
          <span className="kpi-sub">
            ≈ {activeCaffeine.bedtimeMg} mg at {activeCaffeine.bedtimeLabel}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Coffee / Energy Split</span>
          <strong className="kpi-value">
            {stats.totalEntries > 0
              ? `${Math.round((stats.categoryCounts.Coffee / stats.totalEntries) * 100)}% / ${Math.round((stats.categoryCounts["Energy Drink"] / stats.totalEntries) * 100)}%`
              : "—"}
          </strong>
          <span className="kpi-sub">{stats.categoryCounts.Other} Other</span>
        </div>
      </section>

      {/* Live Half-Life + Heatmap */}
      <div className="charts-grid">
        <ActiveCaffeineChart
          points={activeCaffeine.points}
          currentMg={activeCaffeine.currentMg}
          bedtimeMg={activeCaffeine.bedtimeMg}
          bedtimeLabel={activeCaffeine.bedtimeLabel}
        />
        <DonutChart
          title="Category Split"
          subtitle="Share of Coffee, Energy Drink & Other"
          coffee={stats.categoryCounts.Coffee}
          energy={stats.categoryCounts["Energy Drink"]}
          other={stats.categoryCounts.Other}
        />
      </div>

      <DailyHeatmap
        title="Daily Caffeine Heatmap"
        subtitle="Each tile is one day (darker green → bright pastel pink for higher daily mg)"
        dailyPoints={dailyTrends}
      />

      {/* Core Analytics Charts matching your Spreadsheet + Enhanced Trends */}
      <div className="charts-grid">
        <StackedBarChart
          title="Monthly Drink Frequency"
          subtitle="Coffee vs. Energy Drink vs. Other over time"
          buckets={monthly}
        />
        <AreaLineChart
          title="Monthly Counted Caffeine"
          subtitle="Total tracked caffeine (mg) per month"
          points={monthly.map((m) => ({
            label: m.label,
            value: Math.round(m.caffeineMg),
          }))}
          unit="mg"
          color="#f6b6cf"
        />

        <StackedBarChart
          title="Hourly Drink Distribution (00:00 – 23:00)"
          subtitle="Peak consumption hours by category"
          buckets={hourly}
          compactLabels
        />
        <StackedBarChart
          title="Drinks by Day of the Week"
          subtitle="Weekday vs. Weekend habits"
          buckets={weekday}
        />

        <AreaLineChart
          title="Daily Caffeine & 7-Day Rolling Average"
          subtitle="Smoothed baseline trend against a 400 mg daily guide"
          points={dailyTrends.map((d) => ({
            label: d.date.slice(5),
            value: d.rolling7Avg,
            secondary: d.caffeineMg,
          }))}
          unit="mg"
          referenceValue={400}
          referenceLabel="400 mg guide"
          color="#f6b6cf"
          secondaryLabel="Daily"
        />
        <LatestDrinkScatter
          title="Latest Drink of the Day"
          subtitle="Clock time of each active day's final caffeinated drink (pink = 18:00 or later)"
          dailyPoints={dailyTrends}
        />

        <HorizontalBarChart
          title="Top 10 Brands"
          subtitle="Most logged brands in selected range"
          items={topBrands}
          barColor="#6fd4b8"
        />
        <HorizontalBarChart
          title="Top 10 Specific Drinks / Flavours"
          subtitle="Most frequent Brand + Flavour combinations"
          items={topFlavours}
          barColor="#f6b6cf"
        />
      </div>
    </div>
  );
}

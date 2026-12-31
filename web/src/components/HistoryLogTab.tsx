import { useMemo, useState } from "react";
import { formatFriendlyDate } from "../lib/time";
import type { DrinkCategory, DrinkEntry } from "../types";

interface HistoryLogTabProps {
  entries: DrinkEntry[];
  years: number[];
  authenticated: boolean;
  onOpenAuth: () => void;
}

const PAGE_STEP = 60;

export function HistoryLogTab({
  entries,
  years,
  authenticated,
  onOpenAuth,
}: HistoryLogTabProps) {
  const [search, setSearch] = useState("");
  const [yearFilter, setYearFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<DrinkCategory | "All">("All");
  const [visibleCount, setVisibleCount] = useState(PAGE_STEP);

  // Reverse chronological: newest first, oldest at the bottom
  const filteredNewestFirst = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list: DrinkEntry[] = [];
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i];
      if (yearFilter !== "all" && String(e.year) !== yearFilter) continue;
      if (categoryFilter !== "All" && e.category !== categoryFilter) continue;
      if (q) {
        const hay = [
          e.date,
          e.dateDisplay,
          e.time,
          e.brand,
          e.flavour,
          e.category,
          authenticated ? (e.note ?? "") : "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) continue;
      }
      list.push(e);
    }
    return list;
  }, [entries, search, yearFilter, categoryFilter, authenticated]);

  const displayed = useMemo(
    () => filteredNewestFirst.slice(0, visibleCount),
    [filteredNewestFirst, visibleCount],
  );

  // Group displayed entries by date while keeping newest-first order
  const grouped = useMemo(() => {
    const groups: Array<{
      date: string;
      totalMg: number;
      totalMl: number;
      items: DrinkEntry[];
    }> = [];

    for (const e of displayed) {
      const last = groups[groups.length - 1];
      if (last && last.date === e.date) {
        last.items.push(e);
        last.totalMg += e.caffeine ?? 0;
        last.totalMl += e.volume ?? 0;
      } else {
        groups.push({
          date: e.date,
          totalMg: e.caffeine ?? 0,
          totalMl: e.volume ?? 0,
          items: [e],
        });
      }
    }
    return groups;
  }, [displayed]);

  return (
    <div className="tab-container">
      <section className="glass-card history-controls">
        <input
          type="search"
          className="history-search"
          placeholder={
            authenticated
              ? "Search brand, flavour, date, or personal notes..."
              : "Search brand, flavour, or date..."
          }
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setVisibleCount(PAGE_STEP);
          }}
        />

        <div className="history-filters">
          <div className="pill-row">
            <button
              type="button"
              className={`filter-pill ${yearFilter === "all" ? "active" : ""}`}
              onClick={() => {
                setYearFilter("all");
                setVisibleCount(PAGE_STEP);
              }}
            >
              All Years
            </button>
            {years.map((y) => (
              <button
                key={y}
                type="button"
                className={`filter-pill ${yearFilter === String(y) ? "active" : ""}`}
                onClick={() => {
                  setYearFilter(String(y));
                  setVisibleCount(PAGE_STEP);
                }}
              >
                {y}
              </button>
            ))}
          </div>

          <div className="pill-row">
            {(["All", "Coffee", "Energy Drink", "Other"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                className={`filter-pill ${categoryFilter === cat ? "active" : ""}`}
                onClick={() => {
                  setCategoryFilter(cat);
                  setVisibleCount(PAGE_STEP);
                }}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="history-summary-row">
          <span>
            Showing <strong>{displayed.length}</strong> of{" "}
            <strong>{filteredNewestFirst.length}</strong> entries (newest first)
          </span>
          {!authenticated && (
            <button type="button" className="text-link" onClick={onOpenAuth}>
              Notes hidden in public mode · Unlock
            </button>
          )}
        </div>
      </section>

      {grouped.length === 0 ? (
        <div className="glass-card empty-state">
          No entries match your current filter.
        </div>
      ) : (
        <div className="history-groups">
          {grouped.map((group) => (
            <section key={group.date} className="day-group">
              <div className="day-header">
                <h3>{formatFriendlyDate(group.date)}</h3>
                <span className="day-totals">
                  {group.items.length} {group.items.length === 1 ? "drink" : "drinks"} ·{" "}
                  <strong>{Math.round(group.totalMg)} mg</strong> · {Math.round(group.totalMl)} ml
                </span>
              </div>

              <div className="day-entries">
                {group.items.map((entry) => (
                  <article key={entry.id} className="entry-card">
                    <div className="entry-time-col">
                      <span className="entry-time">{entry.time}</span>
                      <span className="entry-sheet-tag">{entry.year}</span>
                    </div>

                    <div className="entry-main">
                      <div className="entry-title-row">
                        <div>
                          <strong className="entry-brand">{entry.brand}</strong>
                          {entry.flavour && (
                            <span className="entry-flavour"> — {entry.flavour}</span>
                          )}
                        </div>
                        <span
                          className={`cat-pill cat-${entry.category.replace(/\s+/g, "-").toLowerCase()}`}
                        >
                          {entry.category}
                        </span>
                      </div>

                      <div className="entry-metrics">
                        <span className="metric-chip pink">
                          {entry.caffeine !== null ? `${entry.caffeine} mg` : "N/A mg"}
                        </span>
                        <span className="metric-chip mint">
                          {entry.volume !== null ? `${entry.volume} ml` : "N/A ml"}
                        </span>
                        <span className="metric-chip">
                          {entry.sugar !== null ? `${entry.sugar} g sugar` : "N/A sugar"}
                        </span>
                      </div>

                      {/* Private note column: strictly rendered only when authenticated */}
                      {authenticated && entry.note && (
                        <div className="entry-note">{entry.note}</div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {displayed.length < filteredNewestFirst.length && (
        <div className="load-more-row">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setVisibleCount((c) => c + PAGE_STEP)}
          >
            Load {Math.min(PAGE_STEP, filteredNewestFirst.length - displayed.length)} More
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setVisibleCount(filteredNewestFirst.length)}
          >
            Show All ({filteredNewestFirst.length})
          </button>
        </div>
      )}
    </div>
  );
}

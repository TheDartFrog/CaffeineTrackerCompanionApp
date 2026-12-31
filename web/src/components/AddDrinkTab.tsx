import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { nudgeDateTime, quantizeToFiveMinutes } from "../lib/time";
import type {
  DrinkCatalogItem,
  DrinkCategory,
  DrinkEntry,
  NewEntryInput,
  PendingEntry,
} from "../types";
import { ArCupEstimator, type ArEstimateResult } from "./ArCupEstimator";

export interface SubmitOutcome {
  kind: "synced" | "pending" | "error";
  title: string;
  detail: string;
}

interface AddDrinkTabProps {
  authenticated: boolean;
  isOnline: boolean;
  catalog: DrinkCatalogItem[];
  lastEntry: DrinkEntry | null;
  pendingEntries: PendingEntry[];
  syncingQueue: boolean;
  onOpenAuth: () => void;
  onSubmitEntry: (input: NewEntryInput) => Promise<SubmitOutcome>;
  onSyncQueue: () => Promise<void>;
  onDiscardPending: (localId: string) => Promise<void>;
}

const CATEGORIES: DrinkCategory[] = ["Coffee", "Energy Drink", "Other"];

function numToStr(val: number | null | undefined): string {
  return val === null || val === undefined ? "" : String(val);
}

function strToNumOrNull(val: string): number | null {
  const cleaned = val.trim();
  if (!cleaned || cleaned.toLowerCase() === "n/a") return null;
  const n = Number(cleaned.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

export function AddDrinkTab({
  authenticated,
  isOnline,
  catalog,
  lastEntry,
  pendingEntries,
  syncingQueue,
  onOpenAuth,
  onSubmitEntry,
  onSyncQueue,
  onDiscardPending,
}: AddDrinkTabProps) {
  const initialClock = useMemo(() => quantizeToFiveMinutes(new Date()), []);
  const [date, setDate] = useState(initialClock.date);
  const [time, setTime] = useState(initialClock.time);
  const [isTimeLive, setIsTimeLive] = useState(true);

  const [selectedDrinkKey, setSelectedDrinkKey] = useState<string>("");
  const [drinkSearch, setDrinkSearch] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [brand, setBrand] = useState("");
  const [flavour, setFlavour] = useState("");
  const [sugar, setSugar] = useState("0");
  const [caffeine, setCaffeine] = useState("");
  const [volume, setVolume] = useState("");
  const [category, setCategory] = useState<DrinkCategory>("Coffee");
  const [note, setNote] = useState("");

  // Base drink specs for smooth 0.5x / 0.75x / 1x / 1.5x / 2x scaling
  const [baseSpecs, setBaseSpecs] = useState<{
    sugar: number | null;
    caffeine: number | null;
    volume: number | null;
  } | null>(null);
  const [scale, setScale] = useState<number>(1);

  const [submitting, setSubmitting] = useState(false);
  const [outcome, setOutcome] = useState<SubmitOutcome | null>(null);
  const [arOpen, setArOpen] = useState(false);

  const userTouchedDrinkRef = useRef(false);
  const comboRef = useRef<HTMLDivElement | null>(null);

  // Live-ticking quantized 5-minute clock whenever the user hasn't manually overridden it
  useEffect(() => {
    if (!isTimeLive) return;
    const syncClock = () => {
      const q = quantizeToFiveMinutes(new Date());
      setDate(q.date);
      setTime(q.time);
    };
    syncClock();
    const id = window.setInterval(syncClock, 5000);
    return () => window.clearInterval(id);
  }, [isTimeLive]);

  // Default drink = whatever the last logged entry was (once loaded, unless user already edited)
  useEffect(() => {
    if (!lastEntry || userTouchedDrinkRef.current) return;
    const key = `${lastEntry.brand.toLowerCase()}|||${lastEntry.flavour.toLowerCase()}`;
    setSelectedDrinkKey(key);
    setBrand(lastEntry.brand);
    setFlavour(lastEntry.flavour);
    setSugar(numToStr(lastEntry.sugar));
    setCaffeine(numToStr(lastEntry.caffeine));
    setVolume(numToStr(lastEntry.volume));
    setCategory(lastEntry.category);
    setBaseSpecs({
      sugar: lastEntry.sugar,
      caffeine: lastEntry.caffeine,
      volume: lastEntry.volume,
    });
    setScale(1);
  }, [lastEntry]);

  // Close drink dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (comboRef.current && !comboRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const topPicks = useMemo(() => catalog.slice(0, 6), [catalog]);

  const filteredCatalog = useMemo(() => {
    const q = drinkSearch.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter(
      (d) =>
        d.brand.toLowerCase().includes(q) ||
        d.flavour.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q),
    );
  }, [catalog, drinkSearch]);

  const applyCatalogDrink = (item: DrinkCatalogItem) => {
    userTouchedDrinkRef.current = true;
    setSelectedDrinkKey(item.key);
    setBrand(item.brand);
    setFlavour(item.flavour);
    setSugar(numToStr(item.sugar));
    setCaffeine(numToStr(item.caffeine));
    setVolume(numToStr(item.volume));
    setCategory(item.category);
    setBaseSpecs({
      sugar: item.sugar,
      caffeine: item.caffeine,
      volume: item.volume,
    });
    setScale(1);
    setDropdownOpen(false);
    setDrinkSearch("");
  };

  const startNewDrink = () => {
    userTouchedDrinkRef.current = true;
    setSelectedDrinkKey("__new__");
    setBrand("");
    setFlavour("");
    setSugar("0");
    setCaffeine("");
    setVolume("");
    setBaseSpecs(null);
    setScale(1);
    setDropdownOpen(false);
    setDrinkSearch("");
  };

  const applyScale = (factor: number) => {
    const base = baseSpecs ?? {
      sugar: strToNumOrNull(sugar),
      caffeine: strToNumOrNull(caffeine),
      volume: strToNumOrNull(volume),
    };
    if (!baseSpecs) {
      setBaseSpecs(base);
    }
    setScale(factor);
    const scaleNum = (v: number | null) =>
      v === null ? "" : String(Math.round(v * factor * 10) / 10);
    setSugar(scaleNum(base.sugar));
    setCaffeine(scaleNum(base.caffeine));
    setVolume(scaleNum(base.volume));
  };

  const handleArApply = (res: ArEstimateResult) => {
    userTouchedDrinkRef.current = true;
    setVolume(String(res.volumeMl));
    setCaffeine(String(res.caffeineMg));
    setCategory(res.category);
    if (!flavour.trim() || selectedDrinkKey === "__new__") {
      setFlavour(res.suggestedFlavour);
    }
    setBaseSpecs({
      sugar: strToNumOrNull(sugar),
      caffeine: res.caffeineMg,
      volume: res.volumeMl,
    });
    setScale(1);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!authenticated) {
      onOpenAuth();
      return;
    }
    if (!brand.trim()) {
      setOutcome({
        kind: "error",
        title: "Missing Brand",
        detail: "Please enter a drink brand (or pick a previous drink).",
      });
      return;
    }

    const payload: NewEntryInput = {
      date,
      time,
      brand: brand.trim(),
      flavour: flavour.trim(),
      sugar: strToNumOrNull(sugar),
      caffeine: strToNumOrNull(caffeine),
      volume: strToNumOrNull(volume),
      category,
      note: note.trim(),
    };

    setSubmitting(true);
    setOutcome(null);
    try {
      const res = await onSubmitEntry(payload);
      setOutcome(res);
      if (res.kind !== "error") {
        setNote("");
        setScale(1);
        setIsTimeLive(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const selectedLabel =
    selectedDrinkKey === "__new__"
      ? "New custom drink..."
      : brand
        ? `${brand}${flavour ? ` — ${flavour}` : ""}`
        : "Select a previously used drink...";

  return (
    <div className="tab-container">
      {!authenticated && (
        <div className="unlock-banner">
          <div>
            <strong>Viewing in public mode</strong>
            <p className="muted-text">
              Unlock with your passphrase to add entries to your Google Sheet (or queue them offline).
            </p>
          </div>
          <button type="button" className="btn btn-primary" onClick={onOpenAuth}>
            Unlock to Log
          </button>
        </div>
      )}

      {outcome && (
        <div className={`toast-card toast-${outcome.kind}`} role="status">
          <div className="toast-icon" aria-hidden="true">
            {outcome.kind === "synced" ? "✓" : outcome.kind === "pending" ? "◔" : "!"}
          </div>
          <div className="toast-body">
            <strong>{outcome.title}</strong>
            <span>{outcome.detail}</span>
          </div>
          <button
            type="button"
            className="close-btn"
            onClick={() => setOutcome(null)}
            aria-label="Dismiss status"
          >
            ✕
          </button>
        </div>
      )}

      {/* Pending Offline Queue Panel */}
      {pendingEntries.length > 0 && (
        <section className="glass-card pending-card">
          <div className="pending-header">
            <div>
              <h3>Pending Offline Queue ({pendingEntries.length})</h3>
              <p className="muted-text">
                {isOnline
                  ? "Ready to post to your spreadsheet."
                  : "Waiting for internet connection — will post automatically once online."}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={!isOnline || syncingQueue || !authenticated}
              onClick={() => void onSyncQueue()}
            >
              {syncingQueue ? "Syncing..." : "Sync Now"}
            </button>
          </div>

          <div className="pending-list">
            {pendingEntries.map((item) => (
              <div key={item.localId} className="pending-item">
                <div>
                  <strong>
                    {item.payload.brand}
                    {item.payload.flavour ? ` — ${item.payload.flavour}` : ""}
                  </strong>
                  <div className="muted-xs">
                    {item.payload.date} {item.payload.time} · {item.payload.caffeine ?? "N/A"} mg ·{" "}
                    {item.payload.volume ?? "N/A"} ml · {item.payload.category}
                  </div>
                  {item.lastError && <div className="error-xs">{item.lastError}</div>}
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => void onDiscardPending(item.localId)}
                >
                  Discard
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <form onSubmit={handleSubmit} className="glass-card entry-form">
        {/* Quick Picks */}
        {topPicks.length > 0 && (
          <div className="section-block">
            <span className="mini-label">Quick Picks (most logged)</span>
            <div className="quick-picks">
              {topPicks.map((item) => {
                const active = selectedDrinkKey === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={`quick-chip ${active ? "active" : ""}`}
                    onClick={() => applyCatalogDrink(item)}
                  >
                    <span className="quick-brand">{item.brand}</span>
                    {item.flavour && <span className="quick-flavour">{item.flavour}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Searchable Drink Dropdown */}
        <div className="section-block" ref={comboRef}>
          <div className="label-row">
            <span className="mini-label">Drink Preset ({catalog.length} saved)</span>
            <button type="button" className="text-link" onClick={startNewDrink}>
              + New drink
            </button>
          </div>

          <button
            type="button"
            className="combo-trigger"
            onClick={() => setDropdownOpen((o) => !o)}
            aria-expanded={dropdownOpen}
          >
            <span className="combo-value">{selectedLabel}</span>
            <span className="combo-caret">▾</span>
          </button>

          {dropdownOpen && (
            <div className="combo-popover">
              <input
                type="search"
                className="combo-search"
                placeholder="Search brand, flavour, or category..."
                value={drinkSearch}
                onChange={(e) => setDrinkSearch(e.target.value)}
                autoFocus
              />
              <div className="combo-list">
                <button
                  type="button"
                  className="combo-option combo-option-new"
                  onClick={startNewDrink}
                >
                  <strong>+ Enter a brand new drink</strong>
                  <span>Clear fields to type custom brand & flavour</span>
                </button>
                {filteredCatalog.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className={`combo-option ${selectedDrinkKey === item.key ? "selected" : ""}`}
                    onClick={() => applyCatalogDrink(item)}
                  >
                    <div className="combo-option-main">
                      <strong>{item.brand}</strong>
                      {item.flavour && <span className="combo-flavour"> — {item.flavour}</span>}
                    </div>
                    <div className="combo-option-meta">
                      <span>{item.caffeine ?? "N/A"} mg</span>
                      <span>{item.volume ?? "N/A"} ml</span>
                      <span className={`cat-pill cat-${item.category.replace(/\s+/g, "-").toLowerCase()}`}>
                        {item.category}
                      </span>
                      <span className="combo-count">×{item.count}</span>
                    </div>
                  </button>
                ))}
                {filteredCatalog.length === 0 && (
                  <div className="combo-empty">No matching drinks — click &ldquo;+ Enter a brand new drink&rdquo; above.</div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Date & Live-Ticking Quantized 5-Min Time */}
        <div className="section-block time-panel">
          <div className="label-row">
            <span className="mini-label">
              Date & Time{" "}
              {isTimeLive ? (
                <span className="live-badge">
                  <i className="live-dot" /> Auto-ticking (5m)
                </span>
              ) : (
                <span className="custom-badge">Custom</span>
              )}
            </span>
            <div className="time-nudges">
              <button
                type="button"
                className="nudge-btn"
                onClick={() => {
                  setIsTimeLive(false);
                  const next = nudgeDateTime(date, time, -5);
                  setDate(next.date);
                  setTime(next.time);
                }}
              >
                -5m
              </button>
              <button
                type="button"
                className="nudge-btn"
                onClick={() => {
                  setIsTimeLive(false);
                  const next = nudgeDateTime(date, time, 5);
                  setDate(next.date);
                  setTime(next.time);
                }}
              >
                +5m
              </button>
              {!isTimeLive && (
                <button
                  type="button"
                  className="nudge-btn nudge-live"
                  onClick={() => {
                    const q = quantizeToFiveMinutes(new Date());
                    setDate(q.date);
                    setTime(q.time);
                    setIsTimeLive(true);
                  }}
                >
                  Snap Live
                </button>
              )}
            </div>
          </div>

          <div className="two-col">
            <label className="field-label">
              <span>Date</span>
              <input
                type="date"
                value={date}
                onChange={(e) => {
                  setIsTimeLive(false);
                  setDate(e.target.value);
                }}
                required
              />
            </label>
            <label className="field-label">
              <span>Time</span>
              <input
                type="time"
                step={300}
                value={time}
                onChange={(e) => {
                  setIsTimeLive(false);
                  setTime(e.target.value);
                }}
                required
              />
            </label>
          </div>
        </div>

        {/* Brand & Flavour */}
        <div className="two-col">
          <label className="field-label">
            <span>Brand</span>
            <input
              type="text"
              value={brand}
              onChange={(e) => {
                userTouchedDrinkRef.current = true;
                setBrand(e.target.value);
              }}
              placeholder="e.g. Monster, Jacobs, Cafe name"
              required
            />
          </label>
          <label className="field-label">
            <span>Flavour / Drink</span>
            <input
              type="text"
              value={flavour}
              onChange={(e) => {
                userTouchedDrinkRef.current = true;
                setFlavour(e.target.value);
              }}
              placeholder="e.g. Ultra (White), Cafe Latte"
            />
          </label>
        </div>

        {/* Category Segmented Toggle */}
        <div className="section-block">
          <span className="mini-label">Category</span>
          <div className="segmented-3">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                className={category === cat ? "active" : ""}
                onClick={() => {
                  userTouchedDrinkRef.current = true;
                  setCategory(cat);
                }}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Portion Scale + AR Estimator */}
        <div className="tools-strip">
          <div className="portion-group">
            <span className="mini-label">Portion Scale</span>
            <div className="segmented-sm">
              {[
                { label: "½", val: 0.5 },
                { label: "¾", val: 0.75 },
                { label: "1×", val: 1 },
                { label: "1.5×", val: 1.5 },
                { label: "2×", val: 2 },
              ].map((p) => (
                <button
                  key={p.val}
                  type="button"
                  className={scale === p.val ? "active" : ""}
                  onClick={() => applyScale(p.val)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            className="btn btn-ar"
            onClick={() => setArOpen(true)}
          >
            AR Cup Estimator
          </button>
        </div>

        {/* Numeric Fields */}
        <div className="three-col">
          <label className="field-label">
            <span>Caffeine (mg)</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={caffeine}
              onChange={(e) => {
                setCaffeine(e.target.value);
                setBaseSpecs(null);
              }}
              placeholder="N/A"
            />
          </label>
          <label className="field-label">
            <span>Volume (ml)</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={volume}
              onChange={(e) => {
                setVolume(e.target.value);
                setBaseSpecs(null);
              }}
              placeholder="N/A"
            />
          </label>
          <label className="field-label">
            <span>Sugar (g)</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={sugar}
              onChange={(e) => {
                setSugar(e.target.value);
                setBaseSpecs(null);
              }}
              placeholder="0"
            />
          </label>
        </div>

        {/* Private Note */}
        <label className="field-label">
          <span>Note <em className="muted-inline">(private — never shown publicly)</em></span>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional note..."
            maxLength={500}
          />
        </label>

        <button
          type="submit"
          className="btn btn-primary btn-submit"
          disabled={submitting}
        >
          {submitting
            ? "Adding to Sheet..."
            : !authenticated
              ? "Unlock to Add Entry"
              : isOnline
                ? `Add Entry to ${date.slice(0, 4)}-sheet`
                : "Queue Entry Offline"}
        </button>
      </form>

      <ArCupEstimator
        open={arOpen}
        onClose={() => setArOpen(false)}
        onApply={handleArApply}
      />
    </div>
  );
}

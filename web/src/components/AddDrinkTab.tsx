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

interface BrandGroup {
  brandKey: string;
  brand: string;
  totalCount: number;
  drinks: DrinkCatalogItem[];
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

  // Two-step preset selection: Brand first -> Drink/Flavour from that brand
  const [selectedBrandKey, setSelectedBrandKey] = useState<string>("");
  const [selectedDrinkKey, setSelectedDrinkKey] = useState<string>("");
  const [openDropdown, setOpenDropdown] = useState<"brand" | "drink" | null>(null);
  const [brandSearch, setBrandSearch] = useState("");
  const [drinkSearch, setDrinkSearch] = useState("");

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
  const pickersRef = useRef<HTMLDivElement | null>(null);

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

  // Group saved catalog by Brand, sorted by total usage count
  const brandGroups = useMemo<BrandGroup[]>(() => {
    const map = new Map<string, BrandGroup>();
    for (const item of catalog) {
      const bKey = item.brand.toLowerCase();
      const existing = map.get(bKey);
      if (existing) {
        existing.totalCount += item.count;
        existing.drinks.push(item);
      } else {
        map.set(bKey, {
          brandKey: bKey,
          brand: item.brand,
          totalCount: item.count,
          drinks: [item],
        });
      }
    }
    const list = Array.from(map.values());
    for (const group of list) {
      group.drinks.sort((a, b) =>
        b.count !== a.count ? b.count - a.count : b.lastUsed.localeCompare(a.lastUsed),
      );
    }
    return list.sort((a, b) => b.totalCount - a.totalCount);
  }, [catalog]);

  // Default drink = whatever the last logged entry was (once loaded, unless user already edited)
  useEffect(() => {
    if (!lastEntry || userTouchedDrinkRef.current) return;
    const bKey = lastEntry.brand.toLowerCase();
    const dKey = `${bKey}|||${lastEntry.flavour.toLowerCase()}`;
    setSelectedBrandKey(bKey);
    setSelectedDrinkKey(dKey);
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

  // Close dropdown popovers on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (pickersRef.current && !pickersRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const topPicks = useMemo(() => catalog.slice(0, 6), [catalog]);

  const activeBrandGroup = useMemo(
    () =>
      selectedBrandKey && selectedBrandKey !== "__new__"
        ? brandGroups.find((g) => g.brandKey === selectedBrandKey) ?? null
        : null,
    [brandGroups, selectedBrandKey],
  );

  const filteredBrands = useMemo(() => {
    const q = brandSearch.trim().toLowerCase();
    if (!q) return brandGroups;
    return brandGroups.filter(
      (g) =>
        g.brand.toLowerCase().includes(q) ||
        g.drinks.some((d) => d.flavour.toLowerCase().includes(q)),
    );
  }, [brandGroups, brandSearch]);

  const filteredBrandDrinks = useMemo(() => {
    const list = activeBrandGroup?.drinks ?? [];
    const q = drinkSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (d) =>
        d.flavour.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q),
    );
  }, [activeBrandGroup, drinkSearch]);

  const applyCatalogDrink = (item: DrinkCatalogItem) => {
    userTouchedDrinkRef.current = true;
    setSelectedBrandKey(item.brand.toLowerCase());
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
    setOpenDropdown(null);
    setBrandSearch("");
    setDrinkSearch("");
  };

  const selectBrandGroup = (group: BrandGroup) => {
    userTouchedDrinkRef.current = true;
    setSelectedBrandKey(group.brandKey);
    setBrand(group.brand);
    setBrandSearch("");
    setDrinkSearch("");

    // Auto-select this brand's most frequent drink so fields fill right away;
    // user can immediately switch via Dropdown 2 if they want a different flavour.
    const topDrink = group.drinks[0];
    if (topDrink) {
      setSelectedDrinkKey(topDrink.key);
      setFlavour(topDrink.flavour);
      setSugar(numToStr(topDrink.sugar));
      setCaffeine(numToStr(topDrink.caffeine));
      setVolume(numToStr(topDrink.volume));
      setCategory(topDrink.category);
      setBaseSpecs({
        sugar: topDrink.sugar,
        caffeine: topDrink.caffeine,
        volume: topDrink.volume,
      });
      setScale(1);
    }

    // If this brand has multiple flavours, open the Drink dropdown smoothly right away
    setOpenDropdown(group.drinks.length > 1 ? "drink" : null);
  };

  const startNewBrand = () => {
    userTouchedDrinkRef.current = true;
    setSelectedBrandKey("__new__");
    setSelectedDrinkKey("__new__");
    setBrand("");
    setFlavour("");
    setSugar("0");
    setCaffeine("");
    setVolume("");
    setBaseSpecs(null);
    setScale(1);
    setOpenDropdown(null);
    setBrandSearch("");
    setDrinkSearch("");
  };

  const startNewFlavourForBrand = () => {
    userTouchedDrinkRef.current = true;
    setSelectedDrinkKey("__new__");
    setFlavour("");
    setSugar("0");
    setCaffeine("");
    setVolume("");
    setBaseSpecs(null);
    setScale(1);
    setOpenDropdown(null);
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
        detail: "Please enter a drink brand (or pick a previous brand).",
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

  const brandTriggerLabel =
    selectedBrandKey === "__new__"
      ? "New custom brand..."
      : activeBrandGroup
        ? activeBrandGroup.brand
        : brand || "Select a brand...";

  const drinkDropdownUnlocked = Boolean(activeBrandGroup);
  const drinkTriggerLabel = !drinkDropdownUnlocked
    ? selectedBrandKey === "__new__"
      ? "Enter custom flavour below"
      : "Pick a brand first..."
    : selectedDrinkKey === "__new__"
      ? `New ${activeBrandGroup!.brand} drink...`
      : flavour || "(Standard / no flavour)";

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

        {/* Two-Step Preset Selectors: Brand -> Drink/Flavour */}
        <div className="two-col" ref={pickersRef}>
          {/* Step 1: Brand Dropdown */}
          <div className="section-block">
            <div className="label-row">
              <span className="mini-label">1. Brand ({brandGroups.length})</span>
              <button type="button" className="text-link" onClick={startNewBrand}>
                + New
              </button>
            </div>

            <button
              type="button"
              className="combo-trigger"
              onClick={() =>
                setOpenDropdown((curr) => (curr === "brand" ? null : "brand"))
              }
              aria-expanded={openDropdown === "brand"}
            >
              <span className="combo-value">{brandTriggerLabel}</span>
              <span className="combo-caret">▾</span>
            </button>

            {openDropdown === "brand" && (
              <div className="combo-popover">
                <input
                  type="search"
                  className="combo-search"
                  placeholder="Search brands..."
                  value={brandSearch}
                  onChange={(e) => setBrandSearch(e.target.value)}
                  autoFocus
                />
                <div className="combo-list">
                  <button
                    type="button"
                    className="combo-option combo-option-new"
                    onClick={startNewBrand}
                  >
                    <strong>+ Enter a brand new drink</strong>
                    <span>Clear brand & flavour fields</span>
                  </button>
                  {filteredBrands.map((g) => (
                    <button
                      key={g.brandKey}
                      type="button"
                      className={`combo-option ${selectedBrandKey === g.brandKey ? "selected" : ""}`}
                      onClick={() => selectBrandGroup(g)}
                    >
                      <div className="combo-option-main">
                        <strong>{g.brand}</strong>
                      </div>
                      <div className="combo-option-meta">
                        <span>
                          {g.drinks.length} {g.drinks.length === 1 ? "drink" : "drinks"}
                        </span>
                        <span className="combo-count">×{g.totalCount}</span>
                      </div>
                    </button>
                  ))}
                  {filteredBrands.length === 0 && (
                    <div className="combo-empty">No matching brands.</div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Step 2: Drink / Flavour Dropdown (unlocked after choosing a saved brand) */}
          <div className="section-block">
            <div className="label-row">
              <span className="mini-label">
                2. Drink {activeBrandGroup ? `(${activeBrandGroup.drinks.length})` : ""}
              </span>
              {activeBrandGroup && (
                <button
                  type="button"
                  className="text-link"
                  onClick={startNewFlavourForBrand}
                >
                  + New flavour
                </button>
              )}
            </div>

            <button
              type="button"
              className={`combo-trigger ${!drinkDropdownUnlocked ? "combo-trigger-disabled" : ""}`}
              disabled={!drinkDropdownUnlocked}
              onClick={() =>
                setOpenDropdown((curr) => (curr === "drink" ? null : "drink"))
              }
              aria-expanded={openDropdown === "drink"}
            >
              <span className="combo-value">{drinkTriggerLabel}</span>
              <span className="combo-caret">▾</span>
            </button>

            {openDropdown === "drink" && activeBrandGroup && (
              <div className="combo-popover">
                {activeBrandGroup.drinks.length > 5 && (
                  <input
                    type="search"
                    className="combo-search"
                    placeholder={`Filter ${activeBrandGroup.brand} flavours...`}
                    value={drinkSearch}
                    onChange={(e) => setDrinkSearch(e.target.value)}
                    autoFocus
                  />
                )}
                <div className="combo-list">
                  <button
                    type="button"
                    className="combo-option combo-option-new"
                    onClick={startNewFlavourForBrand}
                  >
                    <strong>+ New {activeBrandGroup.brand} flavour</strong>
                    <span>Keep brand, enter custom flavour & specs</span>
                  </button>
                  {filteredBrandDrinks.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className={`combo-option ${selectedDrinkKey === item.key ? "selected" : ""}`}
                      onClick={() => applyCatalogDrink(item)}
                    >
                      <div className="combo-option-main">
                        <strong>{item.flavour || "(Standard)"}</strong>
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
                  {filteredBrandDrinks.length === 0 && (
                    <div className="combo-empty">No matching flavours for this brand.</div>
                  )}
                </div>
              </div>
            )}
          </div>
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

        {/* Brand & Flavour editable fields */}
        <div className="two-col">
          <label className="field-label">
            <span>Brand</span>
            <input
              type="text"
              value={brand}
              onChange={(e) => {
                userTouchedDrinkRef.current = true;
                setBrand(e.target.value);
                const match = brandGroups.find(
                  (g) => g.brandKey === e.target.value.trim().toLowerCase(),
                );
                setSelectedBrandKey(match ? match.brandKey : "__new__");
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

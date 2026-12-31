import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ApiError,
  buildCatalogFromEntries,
  fetchEntries,
  postEntry,
} from "./lib/api";
import {
  clearAuthToken,
  enqueuePendingEntry,
  getFizzPreference,
  getPendingEntries,
  getStoredToken,
  isTokenRemembered,
  loadPublicCache,
  removePendingEntry,
  savePublicCache,
  setAuthToken,
  setFizzPreference,
  updatePendingEntryError,
} from "./lib/storage";
import type { DrinkEntry, NewEntryInput, PendingEntry } from "./types";
import { AddDrinkTab, type SubmitOutcome } from "./components/AddDrinkTab";
import { AuthModal } from "./components/AuthModal";
import { CarbonationCanvas } from "./components/CarbonationCanvas";
import { ExploreDataTab } from "./components/ExploreDataTab";
import { HistoryLogTab } from "./components/HistoryLogTab";
import { LiquidHeader, type AppTab } from "./components/LiquidHeader";

export function App() {
  const initialToken = useMemo(() => getStoredToken(), []);
  const cached = useMemo(() => loadPublicCache(), []);

  const [token, setToken] = useState<string | null>(initialToken);
  const [authenticated, setAuthenticated] = useState<boolean>(Boolean(initialToken));
  const [activeTab, setActiveTab] = useState<AppTab>(initialToken ? "add" : "explore");
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [entries, setEntries] = useState<DrinkEntry[]>(cached?.entries ?? []);
  const [years, setYears] = useState<number[]>(cached?.years ?? [2026, 2027]);
  const [loading, setLoading] = useState(true);
  const [setupBanner, setSetupBanner] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [fizzEnabled, setFizzEnabled] = useState<boolean>(() => getFizzPreference());
  const [pendingEntries, setPendingEntries] = useState<PendingEntry[]>([]);
  const [syncingQueue, setSyncingQueue] = useState(false);

  const syncingRef = useRef(false);

  const catalog = useMemo(() => {
    if (entries.length > 0) return buildCatalogFromEntries(entries);
    return cached?.drinks ?? [];
  }, [entries, cached]);

  const lastEntry = useMemo(() => {
    if (entries.length > 0) return entries[entries.length - 1];
    return cached?.lastEntry ?? null;
  }, [entries, cached]);

  const refreshData = useCallback(async (overrideToken?: string | null) => {
    const activeToken = overrideToken !== undefined ? overrideToken : token;
    setLoading(true);
    try {
      const res = await fetchEntries(activeToken);
      setEntries(res.entries);
      setYears(res.years.length > 0 ? res.years : [2026, 2027]);
      setAuthenticated(res.authenticated);
      setSetupBanner(null);

      // Save strictly sanitized public copy for fast/offline startup
      savePublicCache({
        updatedAt: Date.now(),
        years: res.years,
        entries: res.entries,
        drinks: buildCatalogFromEntries(res.entries),
        lastEntry: res.lastEntry,
      });

      // If we had a saved token that the server no longer accepts, lock cleanly
      if (activeToken && !res.authenticated) {
        clearAuthToken();
        setToken(null);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === "sheets_not_configured") {
        setSetupBanner(
          "Backend is live! Add your Google Sheets Service Account secrets in Cloudflare to connect your spreadsheet.",
        );
      }
    } finally {
      setLoading(false);
    }
  }, [token]);

  const loadQueue = useCallback(async () => {
    const list = await getPendingEntries();
    setPendingEntries(list);
    return list;
  }, []);

  const syncPendingQueue = useCallback(async () => {
    if (syncingRef.current || !token || !navigator.onLine) return;
    const queue = await getPendingEntries();
    if (queue.length === 0) return;

    syncingRef.current = true;
    setSyncingQueue(true);
    let syncedAny = false;

    try {
      for (const item of queue) {
        try {
          await postEntry(item.payload, token);
          await removePendingEntry(item.localId);
          syncedAny = true;
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            await updatePendingEntryError(item.localId, "Token rejected — unlock again to sync.");
            break;
          }
          await updatePendingEntryError(
            item.localId,
            err instanceof Error ? err.message : "Network error — will retry.",
          );
          if (!(err instanceof ApiError)) {
            // Network dropped mid-sync
            break;
          }
        }
      }
      await loadQueue();
      if (syncedAny) {
        await refreshData(token);
      }
    } finally {
      syncingRef.current = false;
      setSyncingQueue(false);
    }
  }, [token, loadQueue, refreshData]);

  useEffect(() => {
    void loadQueue();
    void refreshData();
  }, [loadQueue, refreshData]);

  // Listen to browser online/offline transitions & auto-sync pending queue when online
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void syncPendingQueue();
    };
    const onOffline = () => setIsOnline(false);

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [syncPendingQueue]);

  // Also attempt pending queue sync right after unlocking if online
  useEffect(() => {
    if (authenticated && token && isOnline && pendingEntries.length > 0) {
      void syncPendingQueue();
    }
  }, [authenticated, token, isOnline, pendingEntries.length, syncPendingQueue]);

  const handleAuthenticated = (newToken: string, remember: boolean) => {
    setAuthToken(newToken, remember);
    setToken(newToken);
    setAuthenticated(true);
    void refreshData(newToken);
  };

  const handleSignOut = () => {
    clearAuthToken();
    setToken(null);
    setAuthenticated(false);
    // Strip notes from in-memory entries immediately
    setEntries((prev) =>
      prev.map(({ note: _removed, ...rest }) => rest),
    );
    void refreshData(null);
  };

  const handleSubmitEntry = async (input: NewEntryInput): Promise<SubmitOutcome> => {
    if (!token) {
      return {
        kind: "error",
        title: "Not unlocked",
        detail: "Please unlock with your access token first.",
      };
    }

    // Offline? Queue immediately!
    if (!navigator.onLine) {
      await enqueuePendingEntry(input);
      await loadQueue();
      return {
        kind: "pending",
        title: "Saved offline (pending sync)",
        detail: `${input.brand}${input.flavour ? ` — ${input.flavour}` : ""} will automatically post to ${input.date.slice(0, 4)}-sheet once you're back online.`,
      };
    }

    try {
      const res = await postEntry(input, token);
      await refreshData(token);
      return {
        kind: "synced",
        title: `Added to ${res.sheet} (row ${res.row})`,
        detail: `${res.entry.brand}${res.entry.flavour ? ` — ${res.entry.flavour}` : ""} · ${res.entry.dateDisplay} ${res.entry.time}${res.insertedAtEnd ? "" : " (sorted chronologically)"}`,
      };
    } catch (err) {
      // Validation or auth errors shouldn't be blindly queued
      if (err instanceof ApiError && (err.status === 400 || err.status === 401)) {
        return {
          kind: "error",
          title: err.status === 401 ? "Session locked" : "Invalid entry",
          detail: err.message,
        };
      }
      // Network or transient server failure -> safely queue offline!
      await enqueuePendingEntry(
        input,
        err instanceof Error ? err.message : "Offline or unreachable",
      );
      await loadQueue();
      return {
        kind: "pending",
        title: "Connection unavailable — queued offline",
        detail: `${input.brand}${input.flavour ? ` — ${input.flavour}` : ""} is safely saved on this device and will sync automatically when online.`,
      };
    }
  };

  const handleDiscardPending = async (localId: string) => {
    await removePendingEntry(localId);
    await loadQueue();
  };

  const toggleFizz = () => {
    setFizzEnabled((prev) => {
      const next = !prev;
      setFizzPreference(next);
      return next;
    });
  };

  return (
    <div className="app-shell">
      <CarbonationCanvas enabled={fizzEnabled} />

      <LiquidHeader
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        authenticated={authenticated}
        pendingCount={pendingEntries.length}
        isOnline={isOnline}
        fizzEnabled={fizzEnabled}
        onToggleFizz={toggleFizz}
        onOpenAuth={() => setAuthModalOpen(true)}
      />

      <main className="app-main">
        {setupBanner && (
          <div className="tab-container">
            <div className="toast-card toast-pending">
              <div className="toast-icon">⚙</div>
              <div className="toast-body">
                <strong>Spreadsheet API setup needed</strong>
                <span>{setupBanner}</span>
              </div>
            </div>
          </div>
        )}

        {activeTab === "add" && (
          <AddDrinkTab
            authenticated={authenticated}
            isOnline={isOnline}
            catalog={catalog}
            lastEntry={lastEntry}
            pendingEntries={pendingEntries}
            syncingQueue={syncingQueue}
            onOpenAuth={() => setAuthModalOpen(true)}
            onSubmitEntry={handleSubmitEntry}
            onSyncQueue={syncPendingQueue}
            onDiscardPending={handleDiscardPending}
          />
        )}

        {activeTab === "explore" && (
          <ExploreDataTab entries={entries} years={years} loading={loading} />
        )}

        {activeTab === "history" && (
          <HistoryLogTab
            entries={entries}
            years={years}
            authenticated={authenticated}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="mobile-tab-bar" aria-label="Mobile navigation">
        <button
          type="button"
          className={`mobile-tab ${activeTab === "add" ? "active" : ""}`}
          onClick={() => setActiveTab("add")}
        >
          <span className="mobile-tab-icon">＋</span>
          <span>Add</span>
          {pendingEntries.length > 0 && (
            <span className="mobile-badge">{pendingEntries.length}</span>
          )}
        </button>
        <button
          type="button"
          className={`mobile-tab ${activeTab === "explore" ? "active" : ""}`}
          onClick={() => setActiveTab("explore")}
        >
          <span className="mobile-tab-icon">◔</span>
          <span>Explore</span>
        </button>
        <button
          type="button"
          className={`mobile-tab ${activeTab === "history" ? "active" : ""}`}
          onClick={() => setActiveTab("history")}
        >
          <span className="mobile-tab-icon">≡</span>
          <span>History</span>
        </button>
      </nav>

      <AuthModal
        open={authModalOpen}
        authenticated={authenticated}
        remembered={isTokenRemembered()}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
        onSignOut={handleSignOut}
      />
    </div>
  );
}

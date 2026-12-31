export type AppTab = "add" | "explore" | "history";

interface LiquidHeaderProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  authenticated: boolean;
  pendingCount: number;
  isOnline: boolean;
  fizzEnabled: boolean;
  onToggleFizz: () => void;
  onOpenAuth: () => void;
}

export function LiquidHeader({
  activeTab,
  onSelectTab,
  authenticated,
  pendingCount,
  isOnline,
  fizzEnabled,
  onToggleFizz,
  onOpenAuth,
}: LiquidHeaderProps) {
  return (
    <header className="liquid-header">
      {/* Simple-shapes carbonated foam & meniscus wave along the top */}
      <div className="foam-banner" aria-hidden="true">
        <svg viewBox="0 0 1200 54" preserveAspectRatio="none" className="foam-wave">
          <path
            d="M0,0 L1200,0 L1200,26 Q1080,44 960,26 T720,28 T480,24 T240,30 T0,22 Z"
            fill="rgba(246, 182, 207, 0.22)"
          />
          <path
            d="M0,0 L1200,0 L1200,16 Q1050,32 900,16 T600,18 T300,14 T0,18 Z"
            fill="rgba(255, 226, 238, 0.16)"
          />
        </svg>
      </div>

      <div className="header-inner">
        <div className="brand-lockup">
          <div className="brand-emblem" aria-hidden="true">
            <svg viewBox="0 0 40 40" width="32" height="32">
              <path
                d="M10 8 L30 8 L27 32 Q26.5 35 23.5 35 L16.5 35 Q13.5 35 13 32 Z"
                fill="#152b25"
                stroke="#63a893"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <path
                d="M12.2 18 Q16 16.2 20 18 Q24 19.8 27.8 18 L26 31.5 Q25.6 33 23.5 33 L16.5 33 Q14.4 33 14 31.5 Z"
                fill="#f6b6cf"
                opacity="0.9"
              />
              <circle cx="17.5" cy="27" r="1.8" fill="#fff2f7" />
              <circle cx="22.2" cy="23.2" r="2.2" fill="#fff2f7" opacity="0.85" />
              <circle cx="20" cy="12.5" r="1.4" fill="#f6b6cf" />
            </svg>
          </div>
          <div>
            <h1 className="brand-title">The Energy Chart</h1>
            <p className="brand-subtitle">
              {isOnline ? "Live Sheets Companion" : "Offline Mode — Queue Active"}
            </p>
          </div>
        </div>

        <nav className="desktop-nav" aria-label="Primary navigation">
          <button
            type="button"
            className={`nav-pill ${activeTab === "add" ? "active" : ""}`}
            onClick={() => onSelectTab("add")}
          >
            Add Drink
            {pendingCount > 0 && <span className="nav-badge">{pendingCount}</span>}
          </button>
          <button
            type="button"
            className={`nav-pill ${activeTab === "explore" ? "active" : ""}`}
            onClick={() => onSelectTab("explore")}
          >
            Explore Data
          </button>
          <button
            type="button"
            className={`nav-pill ${activeTab === "history" ? "active" : ""}`}
            onClick={() => onSelectTab("history")}
          >
            History Log
          </button>
        </nav>

        <div className="header-actions">
          <button
            type="button"
            className={`icon-chip ${fizzEnabled ? "active" : ""}`}
            onClick={onToggleFizz}
            title={fizzEnabled ? "Pause fizz bubbles" : "Enable fizz bubbles"}
            aria-label={fizzEnabled ? "Pause fizz bubbles" : "Enable fizz bubbles"}
          >
            <span className="fizz-dot" />
            <span className="hide-xs">Fizz</span>
          </button>

          <button
            type="button"
            className={`auth-chip ${authenticated ? "unlocked" : "locked"}`}
            onClick={onOpenAuth}
          >
            <span className="status-dot" />
            <span>{authenticated ? "Unlocked" : "Public"}</span>
          </button>
        </div>
      </div>
    </header>
  );
}

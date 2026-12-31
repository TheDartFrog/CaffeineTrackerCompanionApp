import { useState, type FormEvent } from "react";
import { verifyToken } from "../lib/api";

interface AuthModalProps {
  open: boolean;
  authenticated: boolean;
  remembered: boolean;
  onClose: () => void;
  onAuthenticated: (token: string, remember: boolean) => void;
  onSignOut: () => void;
}

export function AuthModal({
  open,
  authenticated,
  remembered,
  onClose,
  onAuthenticated,
  onSignOut,
}: AuthModalProps) {
  const [tokenInput, setTokenInput] = useState("");
  const [remember, setRemember] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = tokenInput.trim();
    if (!cleaned) {
      setError("Enter your access token first.");
      return;
    }

    setChecking(true);
    setError(null);
    try {
      const ok = await verifyToken(cleaned);
      if (!ok) {
        setError("Token was rejected by the server. Double-check and try again.");
      } else {
        onAuthenticated(cleaned, remember);
        setTokenInput("");
        onClose();
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not verify token (check connection).",
      );
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Access settings">
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <h2>{authenticated ? "Access Unlocked" : "Unlock Write & Private Notes"}</h2>
            <p className="muted-text">
              {authenticated
                ? remembered
                  ? "Token is saved on this device (localStorage)."
                  : "Session-only unlock — clears automatically when this tab closes."
                : "Graphs and history are public; sign in to log drinks and view personal notes."}
            </p>
          </div>
          <button type="button" className="close-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {authenticated ? (
          <div className="stack-md">
            <div className="info-pill success">
              Write access and private notes are currently active.
            </div>
            <div className="row-end">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Done
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  onSignOut();
                  onClose();
                }}
              >
                Lock & Forget Token
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="stack-md">
            <label className="field-label">
              <span>API Passphrase / Token</span>
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Enter your secret token..."
                autoFocus
                autoComplete="current-password"
              />
            </label>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              <span>
                <strong>Remember on this device</strong>
                <small className="block-hint">
                  Leave unchecked on shared/other computers (session-only).
                </small>
              </span>
            </label>

            {error && <div className="info-pill error">{error}</div>}

            <div className="row-end">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={checking}>
                {checking ? "Verifying..." : "Unlock"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

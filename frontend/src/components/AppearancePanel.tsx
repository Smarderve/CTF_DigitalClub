import {
  ACCENTS,
  THEMES,
  TEXT_SCALE,
  usePreferences,
  type Accent,
  type ContrastPreference,
  type MotionPreference,
  type TextScale,
  type ThemePreviewTokens,
} from "../theme";

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m3.5 8.5 3 3 6-7" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14.8 6.6A6.2 6.2 0 1 0 15 10.8" />
      <path d="M15.2 3.4v3.4h-3.4" />
    </svg>
  );
}

function ThemePreview({ tokens }: { tokens: ThemePreviewTokens }) {
  const navStyle = {
    backgroundColor: tokens.nav,
    border: `1px solid ${tokens.border}`,
  };
  return (
    <span
      className="ctf-theme-preview"
      style={{ backgroundColor: tokens.page, borderColor: tokens.border }}
      aria-hidden="true"
    >
      <span className="ctf-theme-preview-rail" style={navStyle}>
        <span className="ctf-theme-preview-logo" style={{ backgroundColor: tokens.accent }} />
        <span className="ctf-theme-preview-nav" style={{ backgroundColor: tokens.accent }} />
        <span className="ctf-theme-preview-nav is-muted" style={{ backgroundColor: tokens.muted }} />
        <span className="ctf-theme-preview-nav is-muted" style={{ backgroundColor: tokens.muted }} />
        <span className="ctf-theme-preview-nav is-bottom" style={{ backgroundColor: tokens.muted }} />
      </span>
      <span className="ctf-theme-preview-column">
        <span className="ctf-theme-preview-topbar" style={navStyle}>
          <span className="ctf-theme-preview-dot" style={{ backgroundColor: tokens.accent }} />
          <span className="ctf-theme-preview-title" style={{ backgroundColor: tokens.text }} />
          <span className="ctf-theme-preview-avatar" style={{ backgroundColor: tokens.accent }} />
        </span>
        <span
          className="ctf-theme-preview-content"
          style={{ backgroundColor: tokens.surface, borderColor: tokens.border }}
        >
          <span className="ctf-theme-preview-heading" style={{ backgroundColor: tokens.contentText }} />
          <span className="ctf-theme-preview-line" style={{ backgroundColor: tokens.contentMuted }} />
          <span className="ctf-theme-preview-line is-short" style={{ backgroundColor: tokens.contentMuted }} />
          <span className="ctf-theme-preview-actions">
            <span className="ctf-theme-preview-button" style={{ backgroundColor: tokens.accent, color: tokens.accentFg }} />
            <span className="ctf-theme-preview-button is-secondary" style={{ borderColor: tokens.border }} />
          </span>
        </span>
      </span>
    </span>
  );
}

const TEXT_OPTIONS: Array<{ id: TextScale; label: string }> = [
  { id: "compact", label: "Compact" },
  { id: "default", label: "Default" },
  { id: "large", label: "Large" },
];

const MOTION_OPTIONS: Array<{ id: MotionPreference; label: string; detail: string }> = [
  { id: "system", label: "System default", detail: "Use the device motion setting." },
  { id: "reduced", label: "Reduced motion", detail: "Minimise transitions and animation." },
];

const CONTRAST_OPTIONS: Array<{ id: ContrastPreference; label: string; detail: string }> = [
  { id: "normal", label: "Normal", detail: "Standard contrast." },
  { id: "high", label: "High contrast", detail: "Stronger text and borders." },
];

export default function AppearancePanel() {
  const { preferences, setTheme, setAccent, update, reset } = usePreferences();
  const selectedAccent = ACCENTS.find((entry) => entry.id === preferences.accent) ?? ACCENTS[0];

  return (
    <div className="ctf-appearance">
      <section className="ctf-card" aria-labelledby="appearance-theme-title">
        <div className="ctf-card-head">
          <h2 id="appearance-theme-title">Theme</h2>
          <button type="button" className="button button-quiet button-small" onClick={reset}>
            <RefreshIcon />
            Reset
          </button>
        </div>
        <div className="ctf-card-body">
          <div className="ctf-settings-eyebrow">
            <span>Approved three-colour palettes</span>
            <span aria-hidden="true" />
          </div>
          <div className="ctf-theme-grid" role="radiogroup" aria-label="Colour themes">
            {THEMES.map((theme) => {
              const active = preferences.theme === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`ctf-theme-option${active ? " is-selected" : ""}`}
                  onClick={() => setTheme(theme.id)}
                >
                  <ThemePreview tokens={theme.preview} />
                  <span className="ctf-theme-option-label">
                    <span>{theme.label}</span>
                    {active && (
                      <span className="ctf-theme-check">
                        <CheckIcon />
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="ctf-card" aria-labelledby="appearance-accent-title">
        <div className="ctf-card-head">
          <h2 id="appearance-accent-title">Accent colour</h2>
          <span className="ctf-accent-current">
            <span
              className="ctf-accent-swatch"
              style={{
                backgroundColor: selectedAccent.hex ?? "rgb(var(--accent))",
              }}
              aria-hidden="true"
            />
            <span>{selectedAccent.hex ?? selectedAccent.label}</span>
          </span>
        </div>
        <div className="ctf-card-body">
          <div className="ctf-accent-grid" role="radiogroup" aria-label="Accent colour">
            {ACCENTS.map((accent) => {
              const active = preferences.accent === accent.id;
              return (
                <button
                  key={accent.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`ctf-accent-option${active ? " is-selected" : ""}`}
                  onClick={() => setAccent(accent.id as Accent)}
                >
                  <span
                    className={`ctf-accent-circle${accent.id === "default" ? " is-default" : ""}`}
                    style={accent.hex ? { backgroundColor: accent.hex } : undefined}
                    aria-hidden="true"
                  >
                    {active && <CheckIcon />}
                  </span>
                  <span>{accent.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="ctf-card" aria-labelledby="appearance-text-title">
        <div className="ctf-card-head">
          <h2 id="appearance-text-title">Text size</h2>
          <span className="ctf-settings-value">{TEXT_SCALE[preferences.textScale]}</span>
        </div>
        <div className="ctf-card-body">
          <div className="ctf-segmented" role="radiogroup" aria-label="Text size">
            {TEXT_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={preferences.textScale === option.id}
                className={preferences.textScale === option.id ? "is-active" : undefined}
                onClick={() => update({ textScale: option.id })}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="ctf-card" aria-labelledby="appearance-motion-title">
        <div className="ctf-card-head">
          <h2 id="appearance-motion-title">Motion</h2>
        </div>
        <div className="ctf-card-body">
          <div className="ctf-radio-list" role="radiogroup" aria-label="Motion">
            {MOTION_OPTIONS.map((option) => (
              <label key={option.id} className="ctf-radio-row">
                <input
                  type="radio"
                  name="preferences_motion"
                  value={option.id}
                  checked={preferences.motion === option.id}
                  onChange={() => update({ motion: option.id })}
                />
                <span>
                  <strong>{option.label}</strong>
                  <small>{option.detail}</small>
                </span>
              </label>
            ))}
          </div>
        </div>
      </section>

      <section className="ctf-card" aria-labelledby="appearance-contrast-title">
        <div className="ctf-card-head">
          <h2 id="appearance-contrast-title">Contrast</h2>
        </div>
        <div className="ctf-card-body">
          <div className="ctf-radio-list" role="radiogroup" aria-label="Contrast">
            {CONTRAST_OPTIONS.map((option) => (
              <label key={option.id} className="ctf-radio-row">
                <input
                  type="radio"
                  name="preferences_contrast"
                  value={option.id}
                  checked={preferences.contrast === option.id}
                  onChange={() => update({ contrast: option.id })}
                />
                <span>
                  <strong>{option.label}</strong>
                  <small>{option.detail}</small>
                </span>
              </label>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

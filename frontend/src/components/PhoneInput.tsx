import { useEffect, useMemo, useRef, useState } from "react";
import {
  COUNTRIES,
  flagUrl,
  formatNational,
  parsePhoneInput,
  type PhoneCountry,
} from "../phone";

interface PhoneInputProps {
  id: string;
  country: PhoneCountry;
  digits: string;
  onCountryChange: (country: PhoneCountry) => void;
  onDigitsChange: (digits: string) => void;
  invalid?: boolean;
}

function Flag({ iso }: { iso: string }) {
  return (
    <span className="ctf-flag" aria-hidden="true">
      <img
        className="ctf-flag-img"
        src={flagUrl(iso)}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={(event) => {
          event.currentTarget.style.display = "none";
          event.currentTarget.parentElement?.classList.add("ctf-flag-fallback");
        }}
      />
      <span className="ctf-flag-code">{iso}</span>
    </span>
  );
}

export default function PhoneInput({
  id,
  country,
  digits,
  onCountryChange,
  onDigitsChange,
  invalid = false,
}: PhoneInputProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapperRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return COUNTRIES;
    return COUNTRIES.filter(
      (item) =>
        item.name.toLowerCase().includes(term) ||
        item.iso.toLowerCase().includes(term) ||
        item.dial.includes(term.replace(/^\+/, "")),
    );
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    const timer = window.setTimeout(() => searchRef.current?.focus(), 0);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.clearTimeout(timer);
    };
  }, [open]);

  function handleTextChange(value: string) {
    const parsed = parsePhoneInput(country, value);
    if (parsed.country.iso !== country.iso) onCountryChange(parsed.country);
    onDigitsChange(parsed.digits);
  }

  function selectCountry(next: PhoneCountry) {
    onCountryChange(next);
    setOpen(false);
    setQuery("");
  }

  return (
    <div className="ctf-phone" ref={wrapperRef}>
      <button
        type="button"
        className="ctf-phone-country"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Country calling code: ${country.name} +${country.dial}`}
        onClick={() => setOpen((value) => !value)}
      >
        <Flag iso={country.iso} />
        <span className="ctf-phone-dial">+{country.dial}</span>
        <svg
          className="ctf-phone-caret"
          viewBox="0 0 16 16"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>

      <input
        id={id}
        name="phone_number"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        required
        maxLength={24}
        placeholder="712 345 678"
        value={formatNational(country, digits)}
        onChange={(event) => handleTextChange(event.target.value)}
        aria-invalid={invalid}
      />

      {open && (
        <div className="ctf-phone-menu">
          <input
            ref={searchRef}
            type="search"
            className="ctf-phone-search"
            placeholder="Search country"
            aria-label="Search country"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <ul className="ctf-phone-list" role="listbox" aria-label="Countries">
            {filtered.map((item) => (
              <li key={item.iso} role="none">
                <button
                  type="button"
                  role="option"
                  aria-selected={item.iso === country.iso}
                  className={`ctf-phone-option${item.iso === country.iso ? " selected" : ""}`}
                  onClick={() => selectCountry(item)}
                >
                  <Flag iso={item.iso} />
                  <span className="ctf-phone-option-name">{item.name}</span>
                  <span className="ctf-phone-option-dial">+{item.dial}</span>
                </button>
              </li>
            ))}
            {filtered.length === 0 && <li className="ctf-phone-empty">No countries found</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

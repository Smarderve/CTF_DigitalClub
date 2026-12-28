/** Shared timings for the authentication and logout transitions. */

export const DASHBOARD_EXIT_MS = 720;
export const AUTH_RETURN_MS = 900;
export const LOGOUT_RETURN_STORAGE_KEY = "kiut-ctf-logout-return";
export const ENTRY_REVEAL_STORAGE_KEY = "kiut-ctf-logo-revealed";

/** Allows the next authenticated view to run the dashboard entrance reveal. */
export function clearEntryRevealMarker(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(ENTRY_REVEAL_STORAGE_KEY);
  } catch {
    // The transition still works for this page view when storage is unavailable.
  }
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Reduced motion skips the slide-up wait so navigation is never delayed. */
export function logoutExitDelay(): number {
  return prefersReducedMotion() ? 0 : DASHBOARD_EXIT_MS;
}

/** Marks the next login visit so the login section slides in directionally. */
export function markLogoutReturn(): void {
  if (prefersReducedMotion()) return;
  try {
    window.sessionStorage.setItem(LOGOUT_RETURN_STORAGE_KEY, "1");
  } catch {
    // The login screen still opens without the directional reveal.
  }
}

export function consumeLogoutReturn(): boolean {
  if (prefersReducedMotion()) return false;
  if (typeof window === "undefined") return false;
  try {
    if (window.sessionStorage.getItem(LOGOUT_RETURN_STORAGE_KEY) === "1") {
      window.sessionStorage.removeItem(LOGOUT_RETURN_STORAGE_KEY);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

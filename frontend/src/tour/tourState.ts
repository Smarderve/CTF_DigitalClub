import type { StoredTourState, TourRole, TourStateResponse } from "./types";
import { emptyTourState } from "./types";

const STATE_PREFIX = "kiut-ctf-guided-tour";

function stateKey(userId: number, role: TourRole, version: string): string {
  return `${STATE_PREFIX}:${userId}:${role}:${version}`;
}

export function fromTourResponse(response: TourStateResponse): StoredTourState {
  return {
    completed: Boolean(response.completed),
    dismissed: Boolean(response.dismissed),
    started: Boolean(response.started),
    last_step: Number.isInteger(response.last_step) ? Math.max(0, response.last_step) : 0,
    updated_at: response.updated_at ?? null,
    completed_at: response.completed_at ?? null,
  };
}

export function readLocalTourState(userId: number, role: TourRole, version: string): StoredTourState | null {
  try {
    const raw = window.localStorage.getItem(stateKey(userId, role, version));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTourState>;
    return {
      completed: Boolean(parsed.completed),
      dismissed: Boolean(parsed.dismissed),
      started: Boolean(parsed.started),
      last_step: Number.isInteger(parsed.last_step) ? Math.max(0, Number(parsed.last_step)) : 0,
      updated_at: typeof parsed.updated_at === "string" ? parsed.updated_at : null,
      completed_at: typeof parsed.completed_at === "string" ? parsed.completed_at : null,
    };
  } catch {
    return null;
  }
}

export function writeLocalTourState(
  userId: number,
  role: TourRole,
  version: string,
  state: StoredTourState,
): void {
  try {
    window.localStorage.setItem(stateKey(userId, role, version), JSON.stringify(state));
  } catch {
    // Local storage can be unavailable; the server state remains authoritative.
  }
}

export function isNewerTourState(candidate: StoredTourState, current: StoredTourState): boolean {
  if (!candidate.updated_at) return false;
  if (!current.updated_at) return true;
  const candidateTime = Date.parse(candidate.updated_at);
  const currentTime = Date.parse(current.updated_at);
  if (Number.isNaN(candidateTime) || Number.isNaN(currentTime)) return false;
  return candidateTime > currentTime;
}

export function nextTourState(
  previous: StoredTourState,
  patch: Partial<Pick<StoredTourState, "completed" | "dismissed" | "started" | "last_step">>,
  now = new Date().toISOString(),
): StoredTourState {
  const next: StoredTourState = { ...previous, ...patch, updated_at: now };
  if (patch.completed === true) {
    next.dismissed = false;
    next.started = true;
    next.completed_at = now;
  } else if (patch.completed === false) {
    next.completed_at = null;
  }
  return next;
}

export function initialTourState(): StoredTourState {
  return emptyTourState();
}

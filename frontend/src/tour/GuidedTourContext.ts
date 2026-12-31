import { createContext, useContext } from "react";
import type { StoredTourState, TourDefinition, TourRole } from "./types";
import { emptyTourState } from "./types";

export type TourPhase = "idle" | "welcome" | "tour";

export interface GuidedTourContextValue {
  role: TourRole | null;
  definition: TourDefinition | null;
  state: StoredTourState;
  phase: TourPhase;
  helpOpen: boolean;
  startTour: () => void;
  resumeTour: () => void;
  restartTour: () => void;
  dismissWelcome: () => void;
  openHelp: () => void;
  closeHelp: () => void;
}

export const defaultGuidedTourValue: GuidedTourContextValue = {
  role: null,
  definition: null,
  state: emptyTourState(),
  phase: "idle",
  helpOpen: false,
  startTour: () => undefined,
  resumeTour: () => undefined,
  restartTour: () => undefined,
  dismissWelcome: () => undefined,
  openHelp: () => undefined,
  closeHelp: () => undefined,
};

export const GuidedTourContext = createContext<GuidedTourContextValue>(defaultGuidedTourValue);

export function useGuidedTour(): GuidedTourContextValue {
  return useContext(GuidedTourContext);
}

export const TOUR_ROLE_LABELS: Record<TourRole, string> = {
  competitor: "Competitor",
  guest: "Guest",
  admin: "Administrator",
};

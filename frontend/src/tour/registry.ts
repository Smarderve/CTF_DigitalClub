import type { TourDefinition, TourRole } from "./types";
import { competitorTour } from "./competitorTour";
import { guestTour } from "./guestTour";
import { adminTour } from "./adminTour";

const TOURS: Record<TourRole, TourDefinition> = {
  competitor: competitorTour,
  guest: guestTour,
  admin: adminTour,
};

export function getTourDefinition(role: TourRole): TourDefinition {
  return TOURS[role];
}

export function allTourDefinitions(): TourDefinition[] {
  return [competitorTour, guestTour, adminTour];
}

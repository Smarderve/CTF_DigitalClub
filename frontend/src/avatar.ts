import type { AvatarVariant } from "./api/types";

/** Neutral fallback only for old fixtures or missing legacy payloads. */
export const FALLBACK_AVATAR_VARIANT: AvatarVariant = {
  id: "solid-digital-blue-classic-ffffff",
  background_type: "solid",
  background_color: "#0B5CAD",
  gradient_from: null,
  gradient_to: null,
  gradient_direction: null,
  gradient_angle: null,
  silhouette_color: "#FFFFFF",
  silhouette_design: "classic",
};

export function resolveAvatarVariant(variant?: AvatarVariant | null): AvatarVariant {
  return variant && variant.silhouette_color ? variant : FALLBACK_AVATAR_VARIANT;
}

export function avatarBackground(variant?: AvatarVariant | null): string {
  const resolved = resolveAvatarVariant(variant);
  if (resolved.background_type === "gradient" && resolved.gradient_from && resolved.gradient_to) {
    return `linear-gradient(${resolved.gradient_angle ?? 135}deg, ${resolved.gradient_from}, ${resolved.gradient_to})`;
  }
  return resolved.background_color ?? FALLBACK_AVATAR_VARIANT.background_color!;
}

/**
 * Draw the approved head-and-shoulders silhouette on a ticket canvas.
 * Coordinates use the same 64x64 proportions as the SVG component.
 */
export function drawAvatarVariantOnCanvas(
  context: CanvasRenderingContext2D,
  variant: AvatarVariant | null | undefined,
  centerX: number,
  centerY: number,
  radius: number,
): void {
  const resolved = resolveAvatarVariant(variant);
  context.save();
  context.beginPath();
  context.arc(centerX, centerY, radius, 0, Math.PI * 2);
  context.closePath();
  context.clip();
  context.fillStyle = avatarBackground(resolved);
  context.fillRect(centerX - radius, centerY - radius, radius * 2, radius * 2);
  const scale = (radius * 2) / 64;
  const offsetX = centerX - radius;
  const offsetY = centerY - radius;
  context.fillStyle = resolved.silhouette_color;
  context.beginPath();
  context.arc(offsetX + 32 * scale, offsetY + 21 * scale, 11.2 * scale, 0, Math.PI * 2);
  context.fill();
  context.beginPath();
  context.moveTo(offsetX + 11 * scale, offsetY + 58 * scale);
  context.bezierCurveTo(
    offsetX + 11 * scale,
    offsetY + 46 * scale,
    offsetX + 20.5 * scale,
    offsetY + 35 * scale,
    offsetX + 32 * scale,
    offsetY + 35 * scale,
  );
  context.bezierCurveTo(
    offsetX + 43.5 * scale,
    offsetY + 35 * scale,
    offsetX + 53 * scale,
    offsetY + 46 * scale,
    offsetX + 53 * scale,
    offsetY + 58 * scale,
  );
  context.closePath();
  context.fill();
  context.restore();
}

export interface TourRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface TourViewport {
  width: number;
  height: number;
}

export interface TooltipSize {
  width: number;
  height: number;
}

export interface TooltipPlacement {
  placement: "right" | "left" | "top" | "bottom" | "sheet";
  top: number;
  left: number;
  width: number;
  maxHeight?: number;
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

function sidePosition(
  placement: "right" | "left" | "top" | "bottom",
  target: TourRect,
  viewport: TourViewport,
  size: TooltipSize,
  gap: number,
  margin: number,
): TooltipPlacement {
  const width = Math.min(size.width, Math.max(200, viewport.width - margin * 2));
  const height = Math.min(size.height, Math.max(160, viewport.height - margin * 2));
  if (placement === "right" || placement === "left") {
    const left =
      placement === "right"
        ? target.left + target.width + gap
        : target.left - gap - width;
    return {
      placement,
      left: clamp(left, margin, viewport.width - width - margin),
      top: clamp(target.top + target.height / 2 - height / 2, margin, viewport.height - height - margin),
      width,
      maxHeight: viewport.height - margin * 2,
    };
  }
  const top =
    placement === "bottom"
      ? target.top + target.height + gap
      : target.top - gap - height;
  return {
    placement,
    left: clamp(target.left + target.width / 2 - width / 2, margin, viewport.width - width - margin),
    top: clamp(top, margin, viewport.height - height - margin),
    width,
    maxHeight: viewport.height - margin * 2,
  };
}

export function computeTooltipPlacement(
  target: TourRect,
  viewport: TourViewport,
  size: TooltipSize,
  options: { mobile?: boolean; gap?: number; margin?: number } = {},
): TooltipPlacement {
  const margin = options.margin ?? 12;
  const gap = options.gap ?? 16;
  const mobile = options.mobile ?? viewport.width < 760;

  if (mobile) {
    const width = Math.max(200, viewport.width - margin * 2);
    const maxHeight = Math.max(180, viewport.height * 0.48);
    const height = Math.min(size.height || 280, maxHeight);
    return {
      placement: "sheet",
      left: margin,
      top: viewport.height - height - margin,
      width,
      maxHeight,
    };
  }

  const width = Math.min(360, Math.max(280, viewport.width - margin * 2));
  const height = Math.min(size.height || 250, Math.max(180, viewport.height - margin * 2));
  const fits = {
    right: target.left + target.width + gap + width <= viewport.width - margin,
    left: target.left - gap - width >= margin,
    bottom: target.top + target.height + gap + height <= viewport.height - margin,
    top: target.top - gap - height >= margin,
  };

  // Ordinary content, including sidebar links near the top, prefers the right,
  // then the left near the right edge. Topbar controls sit to the right of the
  // sidebar and prefer below; bottom-sidebar controls prefer above.
  const nearTopbar = target.top < 96 && target.left >= 280;
  const nearBottomBar = target.top + target.height > viewport.height - 96;
  const order: Array<"right" | "left" | "bottom" | "top"> = nearTopbar
    ? ["bottom", "top", "right", "left"]
    : nearBottomBar
      ? ["top", "bottom", "right", "left"]
      : ["right", "left", "bottom", "top"];
  for (const placement of order) {
    if (fits[placement]) {
      return sidePosition(placement, target, viewport, { width, height }, gap, margin);
    }
  }

  // No side has full room. Pick the side with the most space, then clamp to the viewport.
  const space = {
    right: viewport.width - margin - (target.left + target.width),
    left: target.left - margin,
    bottom: viewport.height - margin - (target.top + target.height),
    top: target.top - margin,
  };
  const best = (Object.keys(space) as Array<keyof typeof space>).sort((a, b) => space[b] - space[a])[0];
  return sidePosition(best, target, viewport, { width, height }, gap, margin);
}

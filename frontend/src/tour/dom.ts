import type { TourRect } from "./placement";

export function findVisibleTourTarget(target: string): HTMLElement | null {
  if (!target) return null;
  const safeTarget = target.replace(/["\\]/g, "\\$&");
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${safeTarget}"]`));
  for (const node of nodes) {
    if (!isTourTargetVisible(node)) continue;
    return node;
  }
  return null;
}

export function isTourTargetVisible(node: HTMLElement): boolean {
  if (!node.isConnected) return false;
  const style = window.getComputedStyle(node);
  if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
  const rect = node.getBoundingClientRect();
  return rect.width > 1 && rect.height > 1;
}

export function rectOf(element: HTMLElement): TourRect {
  const rect = element.getBoundingClientRect();
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
}

export function sameRect(a: TourRect | null, b: TourRect, epsilon = 0.5): boolean {
  if (!a) return false;
  return (
    Math.abs(a.top - b.top) < epsilon &&
    Math.abs(a.left - b.left) < epsilon &&
    Math.abs(a.width - b.width) < epsilon &&
    Math.abs(a.height - b.height) < epsilon
  );
}

export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export function dispatchTourEvent(name: string, open: boolean): void {
  window.dispatchEvent(new CustomEvent(name, { detail: { open } }));
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export function trapFocus(event: KeyboardEvent, container: HTMLElement | null): void {
  if (!container || event.key !== "Tab") return;
  const focusables = Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => element.offsetParent !== null || element === document.activeElement);
  if (focusables.length === 0) {
    event.preventDefault();
    container.focus();
    return;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (!container.contains(document.activeElement)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  } else if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

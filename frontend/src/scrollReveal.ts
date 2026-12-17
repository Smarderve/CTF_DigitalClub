import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/**
 * One scroll-reveal controller for every page.
 *
 * Elements are only hidden by CSS after this hook marks the root with
 * `data-reveal-motion="on"`. Content stays visible without JavaScript and when
 * reduced motion is requested. New content from API responses is picked up by
 * the MutationObserver.
 */
export function useScrollReveal() {
  const { pathname } = useLocation();

  useEffect(() => {
    const root = document.documentElement;
    const prefersReduced =
      typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced || typeof IntersectionObserver === "undefined") {
      root.removeAttribute("data-reveal-motion");
      return;
    }

    const selector = [
      ".landing-head",
      ".section-block",
      ".panel",
      ".table-wrap",
      ".filter-bar",
      ".form-panel",
      ".metric-list",
      ".state-panel",
      ".auth-content > *",
    ].join(", ");
    const seen = new WeakSet<Element>();

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.setAttribute("data-revealed", "true");
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.05 },
    );

    const scan = () => {
      document.querySelectorAll(selector).forEach((element) => {
        if (seen.has(element)) return;
        seen.add(element);
        element.setAttribute("data-reveal", "");
        observer.observe(element);
      });
    };

    root.setAttribute("data-reveal-motion", "on");
    scan();

    const mutations = new MutationObserver(() => scan());
    mutations.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      mutations.disconnect();
      root.removeAttribute("data-reveal-motion");
    };
  }, [pathname]);
}

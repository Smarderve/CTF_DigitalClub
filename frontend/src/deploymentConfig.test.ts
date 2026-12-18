import { describe, expect, it } from "vitest";
import rootConfig from "../../vercel.json";
import frontendConfig from "../vercel.json";

const API_DESTINATION = "https://kiut-cyber-ctf-api-qrh4.onrender.com/api/$1";

type Rewrite = { source: string; destination: string | { service: string } };
type VercelConfig = {
  services?: Record<string, { root?: string; framework?: string; rewrites?: Rewrite[] }>;
  rewrites: Rewrite[];
};

const root = rootConfig as VercelConfig;
const frontend = frontendConfig as VercelConfig;

describe("Vercel deployment routing configuration", () => {
  it("sends /api requests to the Render backend before the SPA fallback", () => {
    const apiIndex = root.rewrites.findIndex((rule) => rule.source === "/api/(.*)");
    const fallbackIndex = root.rewrites.findIndex((rule) => rule.source === "/(.*)");
    expect(apiIndex).toBeGreaterThanOrEqual(0);
    expect(root.rewrites[apiIndex].destination).toBe(API_DESTINATION);
    expect(fallbackIndex).toBeGreaterThan(apiIndex);
    expect(root.rewrites[fallbackIndex].destination).toEqual({ service: "frontend" });
  });

  it("keeps the Vite SPA fallback inside the frontend service", () => {
    const frontendService = root.services?.frontend;
    expect(frontendService?.root).toBe("frontend");
    expect(frontendService?.framework).toBe("vite");
    expect(frontendService?.rewrites).toEqual([{ source: "/(.*)", destination: "/index.html" }]);
  });

  it("has the same routing order for a Vercel project rooted at frontend/", () => {
    expect(frontend.services).toBeUndefined();
    expect(frontend.rewrites).toEqual([
      { source: "/api/(.*)", destination: API_DESTINATION },
      { source: "/(.*)", destination: "/index.html" },
    ]);
  });
});

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    session: {
      user: {
        id: 2,
        username: "amina",
        email: "amina@example.ac.tz",
        full_name: "Amina Hassan",
        display_name: "amina",
        account_category: "COMPETITOR",
        account_status: "ACTIVE",
        public_listing_opt_out: false,
        avatar_url: null,
      },
      is_administrator: false,
      permissions: [],
      university: null,
    },
    logout: vi.fn(async () => {}),
  }),
}));

import AppShell from "./AppShell";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("AppShell three-area sidebar", () => {
  it("separates main navigation from the bottom Settings block and persists collapse", () => {
    const { unmount } = render(
      <MemoryRouter>
        <AppShell>
          <div>Content</div>
        </AppShell>
      </MemoryRouter>,
    );

    const sidebar = document.getElementById("sidebar-navigation") as HTMLElement;
    const mainNav = within(sidebar).getByRole("navigation", { name: "Dashboard navigation" });
    expect(
      Array.from(mainNav.querySelectorAll(".ctf-nav-item")).map((link) => link.textContent?.trim()),
    ).toEqual(["Home", "Challenges", "Leaderboard", "Tickets", "Certificates"]);
    expect(within(mainNav).queryByRole("link", { name: "Settings" })).not.toBeInTheDocument();
    const settingsLink = within(sidebar).getByRole("link", { name: "Settings" });
    expect(settingsLink.closest(".ctf-rail-bottom")).not.toBeNull();
    expect(settingsLink).not.toHaveClass("ctf-nav-item");

    const brand = sidebar.querySelector(".ctf-rail-brand") as HTMLElement;
    const toggle = within(brand).getByRole("button", { name: "Collapse sidebar" });
    expect(brand.contains(toggle)).toBe(true);

    fireEvent.click(toggle);
    expect(sidebar.closest(".ctf-app")).toHaveClass("is-collapsed");
    expect(window.localStorage.getItem("kiut-ctf-sidebar-collapsed")).toBe("1");
    expect(within(brand).getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
    expect(within(sidebar).getByRole("link", { name: "Settings" })).toHaveAttribute(
      "title",
      "Settings",
    );

    unmount();
    render(
      <MemoryRouter>
        <AppShell>
          <div>Content</div>
        </AppShell>
      </MemoryRouter>,
    );
    expect(document.querySelector(".ctf-app")).toHaveClass("is-collapsed");
  });

  it("keeps Settings at the bottom of the mobile drawer as a labelled item", () => {
    render(
      <MemoryRouter>
        <AppShell>
          <div>Content</div>
        </AppShell>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open navigation" }));
    const drawer = screen.getByRole("dialog", { name: "Cyber CTF navigation" });
    const drawerSettings = within(drawer).getByRole("link", { name: "Settings" });
    expect(drawerSettings.closest(".ctf-drawer-bottom")).not.toBeNull();
    expect(drawerSettings).toHaveTextContent("Settings");
    const drawerNav = within(drawer).getByRole("navigation", {
      name: "Mobile dashboard navigation",
    });
    expect(within(drawerNav).queryByRole("link", { name: "Settings" })).not.toBeInTheDocument();
  });
});

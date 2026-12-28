import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api/client", () => ({
  api: {
    logout: vi.fn(async () => {}),
  },
}));

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    session: {
      user: {
        id: 1,
        username: "admin",
        email: "admin@example.ac.tz",
        full_name: "Ada Admin",
        display_name: "admin",
        account_category: "ADMINISTRATOR",
        account_status: "ACTIVE",
        avatar_url: null,
      },
      is_administrator: true,
      mfa_verified: true,
      roles: ["ADMIN"],
      permissions: [],
    },
    logout: vi.fn(async () => {}),
  }),
}));

import AdminLayout from "./AdminLayout";

function renderAdmin(path = "/admin") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<div>Dashboard content</div>} />
          <Route path="users" element={<div>Users content</div>} />
          <Route path="registrations" element={<div>Registrations content</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("AdminLayout administration shell", () => {
  it("keeps primary navigation simplified with Settings and Log out anchored at the bottom", () => {
    renderAdmin();

    const sidebar = document.getElementById("admin-sidebar-navigation") as HTMLElement;
    const mainNav = within(sidebar).getByRole("navigation", { name: "Administration primary navigation" });
    expect(Array.from(mainNav.querySelectorAll(".ctf-nav-item")).map((link) => link.textContent?.trim())).toEqual([
      "Dashboard",
      "Participants",
      "Challenges",
      "Leaderboard & Scoring",
      "Tickets & Check-in",
      "Certificates",
      "Announcements",
    ]);
    expect(within(mainNav).queryByRole("button", { name: "Settings" })).not.toBeInTheDocument();

    const bottom = sidebar.querySelector(".ctf-rail-bottom") as HTMLElement;
    expect(within(bottom).getByRole("button", { name: "Settings" })).toBeInTheDocument();
    expect(within(bottom).getByRole("button", { name: "Log out" })).toBeInTheDocument();

    const brand = sidebar.querySelector(".ctf-rail-brand") as HTMLElement;
    expect(brand).toHaveTextContent("Administration");
    const toggle = within(brand).getByRole("button", { name: "Collapse sidebar" });
    fireEvent.click(toggle);
    expect(sidebar.closest(".ctf-app")).toHaveClass("is-collapsed");
    expect(window.localStorage.getItem("kiut-admin-sidebar-collapsed")).toBe("1");
    expect(within(brand).getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
    expect(within(bottom).getByRole("button", { name: "Settings" })).toHaveAttribute("title", "Settings");
  });

  it("opens the consolidated administration tools from Settings", () => {
    renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));

    const panel = screen.getByRole("navigation", { name: "Administration settings" });
    expect(within(panel).getAllByRole("link").map((link) => link.textContent?.trim())).toEqual([
      "Universities",
      "Events",
      "Competition Settings",
      "Admin Accounts & Permissions",
      "Audit Logs",
      "Reports & Exports",
      "Account Settings",
    ]);
  });

  it("shows the Participants tabs on users and registrations routes", () => {
    const { unmount } = renderAdmin("/admin/users");
    const tabs = screen.getByRole("navigation", { name: "Participants sections" });
    expect(within(tabs).getAllByRole("link").map((link) => link.textContent?.trim())).toEqual([
      "All Users",
      "Competitors",
      "Guests",
      "Applications",
      "Registrations",
    ]);
    expect(within(tabs).getByRole("link", { name: "All Users" })).toHaveClass("active");
    unmount();

    renderAdmin("/admin/registrations?status=SUBMITTED");
    const statusTabs = screen.getByRole("navigation", { name: "Participants sections" });
    expect(within(statusTabs).getByRole("link", { name: "Applications" })).toHaveClass("active");
  });

  it("keeps bottom controls in the mobile drawer", () => {
    renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "Open navigation" }));

    const drawer = screen.getByRole("dialog", { name: "Administration navigation" });
    const bottom = drawer.querySelector(".ctf-drawer-bottom") as HTMLElement;
    expect(within(bottom).getByRole("button", { name: "Settings" })).toHaveTextContent("Settings");
    expect(within(bottom).getByRole("button", { name: "Log out" })).toHaveTextContent("Log out");
    expect(within(drawer).getByRole("button", { name: "Close navigation" })).toBeInTheDocument();
  });
});

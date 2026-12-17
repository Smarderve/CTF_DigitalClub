import { NavLink } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

export default function AdminNav() {
  const { session } = useAuth();
  const permissions = new Set(session?.permissions ?? []);

  const links: Array<{ to: string; label: string; end?: boolean; visible: boolean }> = [
    { to: "/admin", label: "Overview", end: true, visible: true },
    {
      to: "/admin/events",
      label: "Events",
      visible: permissions.has("event.configure") || permissions.has("event.transition"),
    },
    { to: "/admin/universities", label: "Universities", visible: permissions.has("university.manage") },
    {
      to: "/admin/registrations",
      label: "Registrations",
      visible: permissions.has("registration.review") || permissions.has("registration.decide"),
    },
  ];

  return (
    <nav className="admin-nav" aria-label="Administration">
      {links
        .filter((link) => link.visible)
        .map((link) => (
          <NavLink key={link.to} to={link.to} end={link.end} className={({ isActive }) => (isActive ? "active" : undefined)}>
            {link.label}
          </NavLink>
        ))}
    </nav>
  );
}

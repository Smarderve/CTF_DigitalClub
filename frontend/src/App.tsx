import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./auth/AuthContext";
import { AuthErrorScreen, RequireAuth } from "./components/Layout";
import LoadingScreen from "./components/LoadingScreen";
import GuidedTourProvider from "./tour/GuidedTourProvider";
import LogoReveal from "./components/LogoReveal";
import { ENTRY_REVEAL_STORAGE_KEY } from "./components/transitionTiming";
import AuthExperience from "./pages/AuthExperience";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import ForgotPasswordPage from "./pages/ForgotPasswordPage";
import ResetPasswordPage from "./pages/ResetPasswordPage";
import VerifyEmailPage from "./pages/VerifyEmailPage";
import CheckinPage from "./pages/CheckinPage";
import ChallengeDetailPage from "./pages/ChallengeDetailPage";
import ChallengesPage from "./pages/ChallengesPage";
import CompetitionWorkspacePage from "./pages/CompetitionWorkspacePage";
import ParticipantProfilePage from "./pages/ParticipantProfilePage";
import DashboardPage from "./pages/DashboardPage";
import DeniedPage from "./pages/DeniedPage";
import ForcePasswordChangePage from "./pages/ForcePasswordChangePage";
import HomePage from "./pages/HomePage";
import LeaderboardPage from "./pages/LeaderboardPage";
import MfaPage from "./pages/MfaPage";
import MyApplicationsPage from "./pages/MyApplicationsPage";
import NotFoundPage from "./pages/NotFoundPage";
import NotificationsPage from "./pages/NotificationsPage";
import AnnouncementsPage from "./pages/AnnouncementsPage";
import SettingsPage from "./pages/SettingsPage";
import TicketPage from "./pages/TicketPage";
import CertificatesPage from "./pages/CertificatesPage";
import CertificateVerifyPage from "./pages/CertificateVerifyPage";
import AdminAnnouncementsPage from "./pages/admin/AdminAnnouncementsPage";
import AdminAuditPage from "./pages/admin/AdminAuditPage";
import AdminChallengesPage from "./pages/admin/AdminChallengesPage";
import AdminScoringPage from "./pages/admin/AdminScoringPage";
import AdminTicketsPage from "./pages/admin/AdminTicketsPage";
import AdminEventDetailPage from "./pages/admin/AdminEventDetailPage";
import AdminEventFormPage from "./pages/admin/AdminEventFormPage";
import AdminEventsPage from "./pages/admin/AdminEventsPage";
import AdminRegistrationDetailPage from "./pages/admin/AdminRegistrationDetailPage";
import AdminRegistrationsPage from "./pages/admin/AdminRegistrationsPage";
import AdminUniversitiesPage from "./pages/admin/AdminUniversitiesPage";
import AdminLayout from "./components/AdminLayout";
import AdminDashboardPage from "./pages/admin/AdminDashboardPage";
import AdminUsersPage from "./pages/admin/AdminUsersPage";
import AdminUserDetailPage from "./pages/admin/AdminUserDetailPage";
import AdminSearchPage from "./pages/admin/AdminSearchPage";
import AdminCertificatesPage from "./pages/admin/AdminCertificatesPage";
import AdminReportsPage from "./pages/admin/AdminReportsPage";
import AdminSettingsPage from "./pages/admin/AdminSettingsPage";
import AdminAccountsPage from "./pages/admin/AdminAccountsPage";

function Protected({ children }: { children: React.ReactNode }) {
  return <RequireAuth>{children}</RequireAuth>;
}

function HomeRoute() {
  const { session } = useAuth();
  if (!session) return <Navigate to="/login" replace />;
  if (session.must_change_password) return <Navigate to="/change-password" replace />;
  return session.is_administrator ? <Navigate to="/admin" replace /> : <DashboardPage />;
}

function readRevealSeen(): boolean {
  try {
    return window.sessionStorage.getItem(ENTRY_REVEAL_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function isAuthEntryPath(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname === "/register" ||
    pathname === "/mfa" ||
    pathname === "/change-password" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    pathname === "/verify-email" ||
    pathname === "/denied" ||
    pathname.startsWith("/verify/certificate/")
  );
}

function measureScrollbarWidth(): number {
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;top:-9999px;width:100px;height:100px;overflow-y:scroll;scrollbar-width:thin;visibility:hidden;pointer-events:none;";
  document.body.appendChild(probe);
  const width = probe.offsetWidth - probe.clientWidth;
  probe.remove();
  return Math.max(0, width);
}

function EntrySurface({ active, children }: { active: boolean; children: ReactNode }) {
  const surfaceRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const node = surfaceRef.current;
    const root = document.documentElement;
    if (!node) return undefined;
    if (active) {
      root.style.setProperty("--ctf-scrollbar-width", `${measureScrollbarWidth()}px`);
      node.setAttribute("inert", "");
      root.classList.add("ctf-entry-lock");
    } else {
      node.removeAttribute("inert");
      root.classList.remove("ctf-entry-lock");
      root.style.removeProperty("--ctf-scrollbar-width");
    }
    return () => {
      node.removeAttribute("inert");
      root.classList.remove("ctf-entry-lock");
      root.style.removeProperty("--ctf-scrollbar-width");
    };
  }, [active]);

  return (
    <div
      ref={surfaceRef}
      className={`ctf-entry-surface${active ? " is-entering" : ""}`}
      aria-hidden={active || undefined}
    >
      {children}
    </div>
  );
}

function AppRoutes() {
  const { status, bootError, retryBoot, session } = useAuth();
  const location = useLocation();
  const [revealSeen, setRevealSeen] = useState(readRevealSeen);
  const isPublicVerification = location.pathname.startsWith("/verify/certificate/");
  const bootBlocking = !isPublicVerification && status === "loading";
  const [bootOverlay, setBootOverlay] = useState(bootBlocking);

  useEffect(() => {
    if (bootBlocking) setBootOverlay(true);
  }, [bootBlocking]);

  useEffect(() => {
    // A signed-out user has no active entrance reveal. The next successful
    // sign-in must bring the dashboard in with the full transition again.
    if (status === "anonymous") setRevealSeen(false);
  }, [status]);

  const handleRevealDone = useCallback(() => {
    setRevealSeen(true);
    try {
      window.sessionStorage.setItem(ENTRY_REVEAL_STORAGE_KEY, "1");
    } catch {
      // The reveal still works for this page view.
    }
  }, []);

  const adminRedirect =
    status === "authenticated" &&
    location.pathname.startsWith("/admin") &&
    (!session?.is_administrator || session.must_change_password)
      ? session?.must_change_password
        ? "/change-password"
        : "/denied"
      : null;

  const playReveal =
    !isPublicVerification &&
    status === "authenticated" &&
    Boolean(session) &&
    !revealSeen &&
    !isAuthEntryPath(location.pathname);

  const showBoot = bootOverlay || bootBlocking;
  const showError = !isPublicVerification && status === "error";
  const showRoutes = isPublicVerification || (!bootBlocking && status !== "error");
  const tourActive =
    status === "authenticated" && Boolean(session) && !playReveal && !isAuthEntryPath(location.pathname);

  return (
    <>
      {adminRedirect ? (
        <Navigate to={adminRedirect} replace />
      ) : showError ? (
        <AuthErrorScreen message={bootError ?? "Cannot check your session."} onRetry={() => void retryBoot()} />
      ) : showRoutes ? (
        <>
          <EntrySurface active={playReveal}>
            <GuidedTourProvider active={tourActive}>
            <Routes>
      <Route element={<AuthExperience />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
      </Route>
      <Route path="/verify/certificate/:reference" element={<CertificateVerifyPage />} />
      <Route path="/mfa" element={<MfaPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/denied" element={<DeniedPage />} />
      <Route
        path="/change-password"
        element={
          <Protected>
            <ForcePasswordChangePage />
          </Protected>
        }
      />
      <Route path="/" element={<HomeRoute />} />
      <Route
        path="/events/:slug/workspace"
        element={
          <Protected>
            <CompetitionWorkspacePage />
          </Protected>
        }
      />
      <Route
        path="/applications"
        element={
          <Protected>
            <MyApplicationsPage />
          </Protected>
        }
      />
      <Route
        path="/notifications"
        element={
          <Protected>
            <NotificationsPage />
          </Protected>
        }
      />
      <Route
        path="/announcements"
        element={
          <Protected>
            <AnnouncementsPage />
          </Protected>
        }
      />
      <Route path="/competition" element={<Navigate to="/challenges" replace />} />
      <Route
        path="/challenges"
        element={
          <Protected>
            <ChallengesPage />
          </Protected>
        }
      />
      <Route
        path="/challenges/:id"
        element={
          <Protected>
            <ChallengeDetailPage />
          </Protected>
        }
      />
      <Route
        path="/participants/:username"
        element={
          <Protected>
            <ParticipantProfilePage />
          </Protected>
        }
      />
      <Route
        path="/leaderboard"
        element={
          <Protected>
            <LeaderboardPage />
          </Protected>
        }
      />
      <Route
        path="/settings"
        element={
          <Protected>
            <SettingsPage />
          </Protected>
        }
      />
      <Route
        path="/tickets"
        element={
          <Protected>
            <TicketPage />
          </Protected>
        }
      />
      <Route
        path="/ticket"
        element={
          <Protected>
            <TicketPage />
          </Protected>
        }
      />
      <Route
        path="/certificates"
        element={
          <Protected>
            <CertificatesPage />
          </Protected>
        }
      />
      <Route
        path="/checkin"
        element={
          <Protected>
            <CheckinPage />
          </Protected>
        }
      />
      <Route
        path="/admin"
        element={
          <Protected>
            <AdminLayout />
          </Protected>
        }
      >
        <Route index element={<AdminDashboardPage />} />
        <Route path="users" element={<AdminUsersPage />} />
        <Route path="users/:id" element={<AdminUserDetailPage />} />
        <Route path="registrations" element={<AdminRegistrationsPage />} />
        <Route path="registrations/:id" element={<AdminRegistrationDetailPage />} />
        <Route path="challenges" element={<AdminChallengesPage />} />
        <Route path="scoring" element={<AdminScoringPage />} />
        <Route path="tickets" element={<AdminTicketsPage />} />
        <Route path="certificates" element={<AdminCertificatesPage />} />
        <Route path="announcements" element={<AdminAnnouncementsPage />} />
        <Route path="universities" element={<AdminUniversitiesPage />} />
        <Route path="settings" element={<AdminSettingsPage />} />
        <Route path="accounts" element={<AdminAccountsPage />} />
        <Route path="audit" element={<AdminAuditPage />} />
        <Route path="reports" element={<AdminReportsPage />} />
        <Route path="search" element={<AdminSearchPage />} />
        <Route path="account" element={<SettingsPage />} />
        <Route path="events" element={<AdminEventsPage />} />
        <Route path="events/new" element={<AdminEventFormPage />} />
        <Route path="events/:id" element={<AdminEventDetailPage />} />
        <Route path="events/:id/edit" element={<AdminEventFormPage />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
            </Routes>
            </GuidedTourProvider>
          </EntrySurface>
          {playReveal && <LogoReveal onDone={handleRevealDone} />}
        </>
      ) : null}
      {showBoot && (
        <LoadingScreen
          ready={status !== "loading"}
          onExited={() => setBootOverlay(false)}
          onRetry={() => void retryBoot()}
        />
      )}
    </>
  );
}

export default function App() {
  return <AppRoutes />;
}

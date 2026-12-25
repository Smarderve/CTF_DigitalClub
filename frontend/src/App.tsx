import { useCallback, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./auth/AuthContext";
import { AuthErrorScreen, LoadingScreen, RequireAuth } from "./components/Layout";
import AuthExperience from "./pages/AuthExperience";
import AdminPage from "./pages/AdminPage";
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
import SettingsPage from "./pages/SettingsPage";
import TicketPage from "./pages/TicketPage";
import CertificatesPage from "./pages/CertificatesPage";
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

function Protected({ children }: { children: React.ReactNode }) {
  return <RequireAuth>{children}</RequireAuth>;
}

function HomeRoute() {
  const { session } = useAuth();
  if (!session) return <Navigate to="/login" replace />;
  if (session.must_change_password) return <Navigate to="/change-password" replace />;
  return session.is_administrator ? <HomePage /> : <DashboardPage />;
}

const REVEAL_STORAGE_KEY = "kiut-ctf-logo-revealed";

function readRevealSeen(): boolean {
  try {
    return window.sessionStorage.getItem(REVEAL_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function AppRoutes() {
  const { status, bootError, retryBoot, session } = useAuth();
  const location = useLocation();
  const [revealSeen, setRevealSeen] = useState(readRevealSeen);
  const [revealDone, setRevealDone] = useState(() => readRevealSeen());

  const handleRevealDone = useCallback(() => {
    setRevealDone(true);
    setRevealSeen(true);
    try {
      window.sessionStorage.setItem(REVEAL_STORAGE_KEY, "1");
    } catch {
      // The reveal still works for this page view.
    }
  }, []);

  if (!revealSeen) {
    if (status === "loading" || !revealDone) {
      return <LoadingScreen onDone={handleRevealDone} />;
    }
  } else if (status === "loading") {
    return <LoadingScreen quick />;
  }
  if (status === "error") return <AuthErrorScreen message={bootError ?? "Cannot check your session."} onRetry={() => void retryBoot()} />;
  if (
    status === "authenticated" &&
    location.pathname.startsWith("/admin") &&
    (!session?.is_administrator || session.must_change_password)
  ) {
    return <Navigate to={session?.must_change_password ? "/change-password" : "/denied"} replace />;
  }

  return (
    <Routes>
      <Route element={<AuthExperience />}>
        <Route path="/register" element={null} />
        <Route path="/login" element={null} />
      </Route>
      <Route path="/mfa" element={<MfaPage />} />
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
            <AdminPage />
          </Protected>
        }
      />
      <Route
        path="/admin/challenges"
        element={
          <Protected>
            <AdminChallengesPage />
          </Protected>
        }
      />
      <Route
        path="/admin/announcements"
        element={
          <Protected>
            <AdminAnnouncementsPage />
          </Protected>
        }
      />
      <Route
        path="/admin/scoring"
        element={
          <Protected>
            <AdminScoringPage />
          </Protected>
        }
      />
      <Route
        path="/admin/tickets"
        element={
          <Protected>
            <AdminTicketsPage />
          </Protected>
        }
      />
      <Route
        path="/admin/audit"
        element={
          <Protected>
            <AdminAuditPage />
          </Protected>
        }
      />
      <Route
        path="/admin/events"
        element={
          <Protected>
            <AdminEventsPage />
          </Protected>
        }
      />
      <Route
        path="/admin/events/new"
        element={
          <Protected>
            <AdminEventFormPage />
          </Protected>
        }
      />
      <Route
        path="/admin/events/:id"
        element={
          <Protected>
            <AdminEventDetailPage />
          </Protected>
        }
      />
      <Route
        path="/admin/events/:id/edit"
        element={
          <Protected>
            <AdminEventFormPage />
          </Protected>
        }
      />
      <Route
        path="/admin/universities"
        element={
          <Protected>
            <AdminUniversitiesPage />
          </Protected>
        }
      />
      <Route
        path="/admin/registrations"
        element={
          <Protected>
            <AdminRegistrationsPage />
          </Protected>
        }
      />
      <Route
        path="/admin/registrations/:id"
        element={
          <Protected>
            <AdminRegistrationDetailPage />
          </Protected>
        }
      />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

export default function App() {
  return <AppRoutes />;
}

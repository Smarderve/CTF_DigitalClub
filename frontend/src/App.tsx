import { Route, Routes } from "react-router-dom";
import { useAuth } from "./auth/AuthContext";
import { AuthErrorScreen, LoadingScreen, RequireAuth } from "./components/Layout";
import { useScrollReveal } from "./scrollReveal";
import AdminPage from "./pages/AdminPage";
import DashboardPage from "./pages/DashboardPage";
import DeniedPage from "./pages/DeniedPage";
import EventDetailPage from "./pages/EventDetailPage";
import EventsPage from "./pages/EventsPage";
import HomePage from "./pages/HomePage";
import LoginPage from "./pages/LoginPage";
import MfaPage from "./pages/MfaPage";
import MyApplicationsPage from "./pages/MyApplicationsPage";
import NotFoundPage from "./pages/NotFoundPage";
import NotificationsPage from "./pages/NotificationsPage";
import RegisterPage from "./pages/RegisterPage";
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
  return session?.is_administrator ? <HomePage /> : <DashboardPage />;
}

function AppRoutes() {
  const { status, bootError, retryBoot } = useAuth();
  useScrollReveal();
  if (status === "loading") return <LoadingScreen />;
  if (status === "error") return <AuthErrorScreen message={bootError ?? "Cannot check your session."} onRetry={() => void retryBoot()} />;

  return (
    <Routes>
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/mfa" element={<MfaPage />} />
      <Route path="/denied" element={<DeniedPage />} />
      <Route
        path="/"
        element={
          <Protected>
            <HomeRoute />
          </Protected>
        }
      />
      <Route
        path="/events"
        element={
          <Protected>
            <EventsPage />
          </Protected>
        }
      />
      <Route
        path="/events/:slug"
        element={
          <Protected>
            <EventDetailPage />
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
        path="/admin"
        element={
          <Protected>
            <AdminPage />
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

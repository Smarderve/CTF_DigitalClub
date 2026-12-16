import { Route, Routes } from "react-router-dom";
import { useAuth } from "./auth/AuthContext";
import { AuthErrorScreen, LoadingScreen, RequireAuth } from "./components/Layout";
import AdminPage from "./pages/AdminPage";
import DeniedPage from "./pages/DeniedPage";
import HomePage from "./pages/HomePage";
import LoginPage from "./pages/LoginPage";
import MfaPage from "./pages/MfaPage";
import NotFoundPage from "./pages/NotFoundPage";
import RegisterPage from "./pages/RegisterPage";

function AppRoutes() {
  const { status, bootError, retryBoot } = useAuth();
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
          <RequireAuth>
            <HomePage />
          </RequireAuth>
        }
      />
      <Route
        path="/admin"
        element={
          <RequireAuth>
            <AdminPage />
          </RequireAuth>
        }
      />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

export default function App() {
  return <AppRoutes />;
}

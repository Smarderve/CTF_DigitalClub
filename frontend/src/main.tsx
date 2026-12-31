import "@fontsource-variable/inter";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./auth/AuthContext";
import { NotificationProvider } from "./notifications/NotificationContext";
import { initPreferences } from "./theme";
import "./styles.css";
import "./features.css";
import "./product.css";
import "./auth.css";
import "./boot.css";
import "./dashboard.css";
import "./admin.css";
import "./home.css";
import "./tour/tour.css";

initPreferences();

createRoot(document.getElementById("root") as HTMLElement).render(
  <BrowserRouter>
    <AuthProvider>
      <NotificationProvider>
        <App />
      </NotificationProvider>
    </AuthProvider>
  </BrowserRouter>,
);

import "@fontsource-variable/inter";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./auth/AuthContext";
import "./styles.css";
import "./features.css";
import "./product.css";
import "./auth.css";
import "./dashboard.css";

try {
  const saved = window.localStorage.getItem("kiut-ctf-theme");
  document.documentElement.dataset.theme = saved === "night" ? "night" : "clean";
} catch {
  document.documentElement.dataset.theme = "clean";
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <BrowserRouter>
    <AuthProvider>
      <App />
    </AuthProvider>
  </BrowserRouter>,
);

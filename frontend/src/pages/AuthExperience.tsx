import { useLocation } from "react-router-dom";
import { AuthBrand, DIGITAL_CLUB_URL } from "../components/Layout";
import LoginForm from "./LoginPage";
import RegisterForm from "./RegisterPage";

export default function AuthExperience() {
  const { pathname } = useLocation();
  const isRegister = pathname === "/register";

  return (
    <div className={`ctf-auth ctf-auth-exchange is-${isRegister ? "register" : "login"}`} data-mode={isRegister ? "register" : "login"}>
      <AuthBrand />

      <section className="ctf-auth-panel" aria-label={isRegister ? "Register" : "Login"}>
        <div className="ctf-auth-panel-inner">
          <div className="ctf-auth-utility">
            <a href={DIGITAL_CLUB_URL} className="ctf-auth-back">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9.5 3.5 5 8l4.5 4.5" />
              </svg>
              Digital Club website
            </a>
          </div>

          <div className="ctf-auth-forms">
            <div
              className={`ctf-auth-form-slot${isRegister ? "" : " is-active"}`}
              aria-hidden={isRegister}
              inert={isRegister}
            >
              <div className="ctf-auth-form-wrap">
                <header className="ctf-auth-head">
                  <h1>Welcome back</h1>
                </header>
                <div className="ctf-auth-body">
                  <LoginForm />
                </div>
              </div>
            </div>

            <div
              className={`ctf-auth-form-slot${isRegister ? " is-active" : ""}`}
              aria-hidden={!isRegister}
              inert={!isRegister}
            >
              <div className="ctf-auth-form-wrap wide">
                <header className="ctf-auth-head">
                  <h1>Create account</h1>
                </header>
                <div className="ctf-auth-body">
                  <RegisterForm />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

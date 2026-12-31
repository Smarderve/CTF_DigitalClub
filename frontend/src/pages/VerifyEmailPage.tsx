import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { AuthLayout } from "../components/Layout";

export default function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { session, refreshSession } = useAuth();
  const [token] = useState(() => searchParams.get("token") ?? "");
  const [status, setStatus] = useState<"working" | "success" | "error">(
    token ? "working" : "error",
  );
  const [message, setMessage] = useState<string | null>(
    token ? null : "This verification link is incomplete. Request a new verification email from account settings.",
  );
  const attempted = useRef(false);

  useEffect(() => {
    if (searchParams.has("token")) navigate("/verify-email", { replace: true });
  }, [navigate, searchParams]);

  useEffect(() => {
    if (!token || attempted.current) return;
    attempted.current = true;
    api
      .confirmEmailVerification(token)
      .then(() => {
        setStatus("success");
        setMessage("Your email address is verified.");
        if (session) void refreshSession();
      })
      .catch((err) => {
        setStatus("error");
        if (err instanceof ApiError) {
          setMessage(err.message || "This verification link is invalid or expired. Request a new email.");
        } else {
          setMessage("The verification request could not be completed. Try again.");
        }
      });
  }, [token, session, refreshSession]);

  return (
    <AuthLayout
      title="Verify your email address."
      intro="Email verification confirms that you control this email address. It does not change your competition registration or permissions."
    >
      <div className="form-panel">
        <div className="form-head">
          <p className="eyebrow">Account security</p>
          <h2>
            {status === "working" ? "Checking your verification link…" : status === "success" ? "Email verified" : "Verification failed"}
          </h2>
        </div>
        {message && (
          <div className={status === "success" ? "alert alert-success" : "alert alert-error"} role={status === "error" ? "alert" : "status"}>
            {message}
          </div>
        )}
        <div className="form-foot">
          {status === "success" ? (
            <Link to={session ? "/settings?section=account" : "/login"}>
              {session ? "Back to account settings" : "Login"}
            </Link>
          ) : (
            <>
              <Link to="/login">Back to login</Link>
              {" · "}
              <Link to="/settings?section=security">Account settings</Link>
            </>
          )}
        </div>
      </div>
    </AuthLayout>
  );
}

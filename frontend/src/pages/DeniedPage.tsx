import { Link } from "react-router-dom";
import { AccessDenied, PageShell, TopBar } from "../components/Layout";

export default function DeniedPage() {
  return (
    <>
      <TopBar>
        <Link to="/">Account</Link>
        <Link to="/login">Sign in</Link>
      </TopBar>
      <PageShell>
        <AccessDenied />
      </PageShell>
    </>
  );
}

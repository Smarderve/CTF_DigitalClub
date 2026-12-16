import { Link } from "react-router-dom";
import { PageShell, TopBar } from "../components/Layout";

export default function NotFoundPage() {
  return (
    <>
      <TopBar>
        <Link to="/">Account</Link>
      </TopBar>
      <PageShell>
        <section className="state-panel">
          <p className="eyebrow">404</p>
          <h1>Page not found</h1>
          <p>The page you requested does not exist.</p>
          <Link className="button button-secondary" to="/">
            Go to your account
          </Link>
        </section>
      </PageShell>
    </>
  );
}

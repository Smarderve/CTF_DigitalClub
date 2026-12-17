import { Link } from "react-router-dom";
import { AccessDenied, PageShell, TopBar } from "../components/Layout";

export default function DeniedPage() {
  return (
    <>
      <TopBar />
      <PageShell>
        <AccessDenied />
      </PageShell>
    </>
  );
}

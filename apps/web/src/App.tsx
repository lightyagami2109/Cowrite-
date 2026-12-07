import { lazy, Suspense, useEffect } from "react";
import { docIdSchema } from "@cowrite/shared";
import { useAuth } from "./lib/auth";
import { navigate, safeNext, useLocation } from "./lib/router";
import { AuthPage } from "./pages/AuthPage";
import { DashboardPage } from "./pages/DashboardPage";
import { JoinPage } from "./pages/JoinPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { Spinner } from "./components/ui";
import { Toaster } from "./components/Toaster";
import { LogoMark } from "./components/Logo";

// The editor (Tiptap + Yjs) is the heavy part: load it only when a document opens.
const DocumentPage = lazy(() => import("./pages/DocumentPage").then((m) => ({ default: m.DocumentPage })));

function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to, { replace: true }), [to]);
  return null;
}

export function App() {
  return (
    <>
      <Routes />
      <Toaster />
    </>
  );
}

function Routes() {
  const auth = useAuth();
  const { path, query } = useLocation();

  if (auth.status === "loading") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-desk" aria-busy="true" aria-label="Loading CoWrite">
        <span className="animate-pulse">
          <LogoMark size={40} />
        </span>
      </div>
    );
  }

  // Public pages
  if (path === "/login" || path === "/register") {
    if (auth.status === "signedIn") return <Redirect to={safeNext(query.get("next"))} />;
    return (
      <AuthPage
        key={path + (query.get("email") ?? "")}
        mode={path === "/login" ? "login" : "register"}
        next={query.get("next")}
        email={query.get("email")}
        fromLogin={query.get("from") === "login"}
      />
    );
  }

  // Everything else needs an account
  if (auth.status === "signedOut") {
    const next = path === "/" ? "" : `?next=${encodeURIComponent(path + window.location.search)}`;
    return <Redirect to={`/login${next}`} />;
  }
  const user = auth.user;

  if (path === "/") return <DashboardPage user={user} />;

  const join = path.match(/^\/join\/([A-Za-z0-9_-]{10,64})$/);
  if (join) return <JoinPage token={join[1]!} />;

  const docMatch = path.match(/^\/d\/([^/]+)$/);
  if (docMatch) {
    const id = docIdSchema.safeParse(decodeURIComponent(docMatch[1]!));
    if (id.success) {
      return (
        <Suspense fallback={<div className="flex min-h-dvh bg-desk"><Spinner label="Opening document" /></div>}>
          {/* key: switching docs fully resets the editor and connection */}
          <DocumentPage key={id.data} docId={id.data} user={user} />
        </Suspense>
      );
    }
  }
  return <NotFoundPage />;
}

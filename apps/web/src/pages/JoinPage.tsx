import { useEffect, useState } from "react";
import { Link2Off } from "lucide-react";
import { api } from "../lib/api";
import { navigate } from "../lib/router";
import { Button, Spinner } from "../components/ui";

/** Opened from a share link: joins the document, then opens it. */
export function JoinPage({ token }: { token: string }) {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .acceptShareLink(token)
      .then(({ docId }) => !cancelled && navigate(`/d/${docId}`, { replace: true }))
      .catch((err) => !cancelled && setError((err as Error).message));
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (!error) {
    return (
      <div className="flex min-h-dvh bg-desk">
        <Spinner label="Joining the document" />
      </div>
    );
  }
  return (
    <main className="flex min-h-dvh items-center justify-center bg-desk px-6">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-8 text-center shadow-paper">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-raised text-ink-3">
          <Link2Off size={22} />
        </span>
        <h1 className="mt-4 text-lg font-semibold text-ink">This invite link does not work</h1>
        <p className="mt-1.5 text-ink-2">{error}. Ask the document owner for a new link.</p>
        <Button variant="primary" size="lg" className="mt-6 w-full" onClick={() => navigate("/")}>
          Go to your documents
        </Button>
      </div>
    </main>
  );
}

import { navigate } from "../lib/router";
import { Button } from "../components/ui";

export function NotFoundPage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-desk px-6 text-center">
      <p className="font-serif text-6xl font-semibold text-ink-3">404</p>
      <h1 className="mt-3 text-xl font-semibold text-ink">This page does not exist</h1>
      <p className="mt-1 text-ink-2">Check the address, or head back to your documents.</p>
      <Button variant="primary" size="lg" className="mt-6" onClick={() => navigate("/")}>
        Go to your documents
      </Button>
    </main>
  );
}

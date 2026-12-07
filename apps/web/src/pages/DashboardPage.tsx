import { useEffect, useMemo, useState } from "react";
import { FileText, Link2, LogOut, MoreHorizontal, Plus, Search, Trash2 } from "lucide-react";
import type { DocSummary, PublicUser } from "@cowrite/shared";
import { api } from "../lib/api";
import { timeAgo } from "../lib/format";
import { linkHandler, navigate } from "../lib/router";
import { useAsync } from "../hooks/useAsync";
import { UserMenu } from "../components/UserMenu";
import { Logo } from "../components/Logo";
import { toast } from "../components/Toaster";
import { Button, ErrorText, Menu, MenuItem, MenuSeparator, RoleBadge, Skeleton } from "../components/ui";

type Filter = "all" | "mine" | "shared";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "mine", label: "Owned by me" },
  { value: "shared", label: "Shared with me" },
];

export function DashboardPage({ user }: { user: PublicUser }) {
  const docs = useAsync(() => api.listDocs(), []);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    document.title = "Documents · CoWrite";
  }, []);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (docs.data ?? []).filter((d) => {
      if (filter === "mine" && d.role !== "owner") return false;
      if (filter === "shared" && d.role === "owner") return false;
      return !q || (d.title || "Untitled").toLowerCase().includes(q) || d.ownerName.toLowerCase().includes(q);
    });
  }, [docs.data, query, filter]);

  const create = async () => {
    setCreating(true);
    setError(null);
    try {
      navigate(`/d/${await api.createDoc()}`);
    } catch (err) {
      setError((err as Error).message);
      setCreating(false);
    }
  };

  const remove = async (doc: DocSummary) => {
    const owner = doc.role === "owner";
    const name = doc.title || "Untitled";
    const ok = window.confirm(
      owner ? `Delete "${name}" for everyone? This cannot be undone.` : `Leave "${name}"? You will need a new link to join again.`,
    );
    if (!ok) return;
    try {
      if (owner) await api.deleteDoc(doc.id);
      else await api.removeMember(doc.id, user.id);
      docs.setData((docs.data ?? []).filter((d) => d.id !== doc.id));
      toast(owner ? "Document deleted" : "You left the document");
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  const copyLink = async (doc: DocSummary) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/d/${doc.id}`);
      toast("Link copied. Only people with access can open it.");
    } catch {
      toast("Could not copy the link", "error");
    }
  };

  const total = docs.data?.length ?? 0;

  return (
    <div className="min-h-dvh bg-desk">
      <header className="sticky top-0 z-20 border-b border-line bg-surface/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <a href="/" onClick={linkHandler("/")} aria-label="CoWrite home">
            <Logo />
          </a>
          <div className="flex items-center gap-2">
            <Button variant="primary" onClick={() => void create()} disabled={creating}>
              <Plus size={16} strokeWidth={2.25} />
              {creating ? "Creating…" : "New document"}
            </Button>
            <UserMenu user={user} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-16 pt-8 sm:px-6">
        <h1 className="text-[28px] font-semibold tracking-tight text-ink">Documents</h1>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex rounded-lg bg-surface p-1 ring-1 ring-line" role="tablist" aria-label="Filter documents">
            {FILTERS.map((f) => (
              <button
                key={f.value}
                role="tab"
                aria-selected={filter === f.value}
                type="button"
                onClick={() => setFilter(f.value)}
                className={`rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors ${
                  filter === f.value ? "bg-accent-soft text-accent" : "text-ink-2 hover:text-ink"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <label className="relative block sm:w-72">
            <span className="sr-only">Search documents</span>
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by title or owner"
              className="h-9 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-sm text-ink outline-none placeholder:text-ink-3 focus:border-accent focus:ring-3 focus:ring-accent/15 focus-visible:outline-none"
            />
          </label>
        </div>

        <div className="mt-3">
          <ErrorText>{error ?? docs.error?.message}</ErrorText>
        </div>

        <section className="mt-3 overflow-hidden rounded-xl border border-line bg-surface">
          <div className="hidden grid-cols-[minmax(0,1fr)_10rem_7rem_7rem_2.5rem] gap-4 border-b border-line px-4 py-2.5 text-xs font-medium text-ink-3 md:grid">
            <span>Title</span>
            <span>Owner</span>
            <span>Your access</span>
            <span>Edited</span>
            <span />
          </div>

          {docs.loading && !docs.data ? (
            <ul aria-label="Loading documents">
              {[0, 1, 2].map((i) => (
                <li key={i} className="flex items-center gap-3 border-b border-line px-4 py-4 last:border-0">
                  <Skeleton className="h-8 w-8 !rounded-lg" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-3.5 w-1/3" />
                    <Skeleton className="h-3 w-1/5" />
                  </div>
                </li>
              ))}
            </ul>
          ) : total === 0 ? (
            <EmptyState onCreate={() => void create()} creating={creating} />
          ) : visible.length === 0 ? (
            <p className="px-4 py-12 text-center text-ink-2">
              {query ? `No documents match "${query}".` : filter === "shared" ? "Nobody has shared a document with you yet." : "You do not own any documents yet."}
            </p>
          ) : (
            <ul>
              {visible.map((d) => (
                <li
                  key={d.id}
                  className="group relative grid grid-cols-[minmax(0,1fr)_2.5rem] items-center gap-4 border-b border-line px-4 py-3 last:border-0 hover:bg-raised md:grid-cols-[minmax(0,1fr)_10rem_7rem_7rem_2.5rem]"
                >
                  <a
                    href={`/d/${d.id}`}
                    onClick={linkHandler(`/d/${d.id}`)}
                    className="flex min-w-0 items-center gap-3 after:absolute after:inset-0 after:content-['']"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                      <FileText size={18} />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-serif text-[16px] font-semibold text-ink">
                        {d.title || "Untitled document"}
                      </span>
                      <span className="block truncate text-xs text-ink-3 md:hidden">
                        {d.role === "owner" ? "You" : d.ownerName}, edited {timeAgo(d.updatedAt)}
                      </span>
                    </span>
                  </a>
                  <span className="hidden truncate text-[13px] text-ink-2 md:block">
                    {d.role === "owner" ? "You" : d.ownerName}
                  </span>
                  <span className="hidden md:block">
                    <RoleBadge role={d.role} />
                  </span>
                  <span className="hidden text-[13px] text-ink-2 md:block">{timeAgo(d.updatedAt)}</span>
                  <div className="relative z-10 justify-self-end">
                    <Menu
                      label={`Actions for ${d.title || "Untitled document"}`}
                      trigger={
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-3 hover:bg-surface hover:text-ink">
                          <MoreHorizontal size={18} />
                        </span>
                      }
                    >
                      {(close) => (
                        <>
                          <MenuItem icon={<Link2 size={16} />} onClick={() => (close(), void copyLink(d))}>
                            Copy link
                          </MenuItem>
                          <MenuSeparator />
                          {d.role === "owner" ? (
                            <MenuItem danger icon={<Trash2 size={16} />} onClick={() => (close(), void remove(d))}>
                              Delete
                            </MenuItem>
                          ) : (
                            <MenuItem danger icon={<LogOut size={16} />} onClick={() => (close(), void remove(d))}>
                              Leave
                            </MenuItem>
                          )}
                        </>
                      )}
                    </Menu>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        {total > 0 && (
          <p className="mt-3 text-xs text-ink-3">
            {visible.length} of {total} {total === 1 ? "document" : "documents"}
          </p>
        )}
      </main>
    </div>
  );
}

function EmptyState({ onCreate, creating }: { onCreate: () => void; creating: boolean }) {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <div className="relative mb-6 h-24 w-20" aria-hidden>
        <div className="absolute inset-0 translate-x-3 rotate-6 rounded-md border border-line bg-raised" />
        <div className="absolute inset-0 rounded-md border border-line bg-paper p-3 shadow-paper">
          <div className="h-1.5 w-10 rounded bg-ink-3/50" />
          <div className="mt-2.5 h-1 w-12 rounded bg-line-strong" />
          <div className="mt-1.5 h-1 w-9 rounded bg-line-strong" />
          <div className="mt-1.5 flex items-center gap-0.5">
            <div className="h-1 w-6 rounded bg-line-strong" />
            <div className="h-3 w-0.5 bg-accent" />
          </div>
        </div>
      </div>
      <h2 className="text-lg font-semibold text-ink">No documents yet</h2>
      <p className="mt-1 max-w-sm text-ink-2">Create a document, then share its link so others can write with you.</p>
      <Button variant="primary" size="lg" className="mt-6" onClick={onCreate} disabled={creating}>
        <Plus size={16} strokeWidth={2.25} />
        Create your first document
      </Button>
    </div>
  );
}

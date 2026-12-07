import { useState } from "react";
import { Copy, Link2, LogOut, UserMinus } from "lucide-react";
import type { DocDetail, ShareRole } from "@cowrite/shared";
import { api, shareUrl } from "../lib/api";
import { timeAgo } from "../lib/format";
import { useAsync } from "../hooks/useAsync";
import { navigate } from "../lib/router";
import { toast } from "./Toaster";
import { Avatar, Button, ErrorText, IconButton, Modal, RoleBadge, Skeleton } from "./ui";

type Props = { doc: DocDetail; title: string; currentUserId: string; onClose: () => void };

const selectClass =
  "h-8 cursor-pointer rounded-lg border border-line bg-surface pl-2 pr-7 text-[13px] font-medium text-ink outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent";

export function ShareDialog({ doc, title, currentUserId, onClose }: Props) {
  const isOwner = doc.role === "owner";
  const members = useAsync(() => api.listMembers(doc.id), [doc.id]);
  const links = useAsync(() => (isOwner ? api.listShareLinks(doc.id) : Promise.resolve([])), [doc.id, isOwner]);
  const [newRole, setNewRole] = useState<ShareRole>("editor");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setError(null);
    try {
      await fn();
      if (done) toast(done);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const copy = async (token: string) => {
    const url = shareUrl(token);
    try {
      await navigator.clipboard.writeText(url);
      toast("Invite link copied");
    } catch {
      window.prompt("Copy this link:", url);
    }
  };

  const createLink = async () => {
    setCreating(true);
    await run(async () => {
      const link = await api.createShareLink(doc.id, newRole);
      await links.reload();
      await copy(link.token);
    });
    setCreating(false);
  };

  return (
    <Modal
      title={`Share "${title || "Untitled document"}"`}
      description={isOwner ? "Invite people with a link. They sign in, then join with the access you choose." : undefined}
      onClose={onClose}
      footer={
        !isOwner ? (
          <Button
            variant="danger"
            onClick={() => {
              if (!window.confirm("Leave this document? You will need a new link to join again.")) return;
              void run(async () => {
                await api.removeMember(doc.id, currentUserId);
                navigate("/");
              }, "You left the document");
            }}
          >
            <LogOut size={16} />
            Leave document
          </Button>
        ) : undefined
      }
    >
      {isOwner && (
        <section aria-label="Invite links">
          <div className="flex items-center gap-2 rounded-xl border border-line bg-raised p-2 pl-3">
            <Link2 size={18} className="shrink-0 text-ink-3" />
            <span className="flex-1 text-[13px] text-ink-2">Anyone with the link</span>
            <label className="sr-only" htmlFor="new-link-role">
              Access for new link
            </label>
            <select id="new-link-role" value={newRole} onChange={(e) => setNewRole(e.target.value as ShareRole)} className={selectClass}>
              <option value="editor">Can edit</option>
              <option value="viewer">Can view</option>
            </select>
            <Button variant="primary" onClick={() => void createLink()} disabled={creating}>
              Create link
            </Button>
          </div>

          {links.data && links.data.length > 0 && (
            <ul className="mt-2 divide-y divide-line">
              {links.data.map((l) => (
                <li key={l.token} className="flex items-center gap-3 py-2.5 pl-1">
                  <RoleBadge role={l.role} />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-ink-3">
                    Created {timeAgo(l.createdAt)}
                  </span>
                  <IconButton label="Copy invite link" onClick={() => void copy(l.token)} tipSide="left">
                    <Copy size={16} />
                  </IconButton>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      void run(async () => {
                        await api.revokeShareLink(doc.id, l.token);
                        await links.reload();
                      }, "Link turned off")
                    }
                  >
                    Turn off
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className={isOwner ? "mt-6" : ""} aria-label="People with access">
        <h3 className="mb-2 text-[13px] font-semibold text-ink">People with access</h3>
        {members.loading && !members.data ? (
          <div className="space-y-3 py-1">
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-8 w-1/2" />
          </div>
        ) : (
          <ul className="-mx-2">
            {(members.data ?? []).map((m) => (
              <li key={m.userId} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-raised">
                <Avatar name={m.name} color={m.color} size={32} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">
                    {m.name}
                    {m.userId === currentUserId && <span className="font-normal text-ink-3"> (you)</span>}
                  </p>
                  <p className="truncate text-xs text-ink-3">{m.email}</p>
                </div>
                {isOwner && m.role !== "owner" ? (
                  <>
                    <select
                      aria-label={`Role for ${m.name}`}
                      value={m.role}
                      onChange={(e) =>
                        void run(async () => {
                          await api.setMemberRole(doc.id, m.userId, e.target.value as ShareRole);
                          await members.reload();
                        }, `${m.name} ${e.target.value === "editor" ? "can now edit" : "can now only view"}`)
                      }
                      className={selectClass}
                    >
                      <option value="editor">Can edit</option>
                      <option value="viewer">Can view</option>
                    </select>
                    <IconButton
                      label={`Remove ${m.name}`}
                      tipSide="left"
                      className="hover:!bg-danger-soft hover:!text-danger"
                      onClick={() =>
                        void run(async () => {
                          await api.removeMember(doc.id, m.userId);
                          await members.reload();
                        }, `${m.name} was removed`)
                      }
                    >
                      <UserMinus size={16} />
                    </IconButton>
                  </>
                ) : (
                  <RoleBadge role={m.role} />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="mt-3">
        <ErrorText>{error ?? members.error?.message ?? links.error?.message}</ErrorText>
      </div>
    </Modal>
  );
}

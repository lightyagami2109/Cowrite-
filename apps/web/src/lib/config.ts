/** "" = same origin (Vite proxy in dev, Vercel rewrite in production). */
export const API_URL: string = import.meta.env.VITE_API_URL ?? "";

function defaultCollabUrl() {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/collab`;
}

export const COLLAB_URL: string = import.meta.env.VITE_COLLAB_URL || defaultCollabUrl();

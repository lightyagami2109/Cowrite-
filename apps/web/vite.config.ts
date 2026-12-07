import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const API_TARGET = process.env.API_TARGET ?? "http://localhost:4000";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Same-origin in dev: /api and /collab go to the Node server, so cookies just work.
    proxy: {
      "/api": { target: API_TARGET, changeOrigin: false },
      "/collab": { target: API_TARGET.replace(/^http/, "ws"), ws: true },
    },
  },
  // The editor chunk (Tiptap + ProseMirror + Yjs) is ~180 kB gzipped; that is expected.
  build: { chunkSizeWarningLimit: 700 },
});

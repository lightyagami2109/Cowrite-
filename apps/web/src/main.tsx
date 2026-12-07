import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { refreshSession } from "./lib/auth";
import "./lib/theme";
import "./index.css";

// Restore the session from the refresh cookie before showing anything.
void refreshSession();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

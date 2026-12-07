import { useSyncExternalStore } from "react";
import { readJson, writeJson } from "./storage";

export type ThemeChoice = "system" | "light" | "dark";

const KEY = "cowrite:theme";
const media = window.matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();
let choice: ThemeChoice = readJson<ThemeChoice>(KEY, "system");

function apply() {
  const dark = choice === "dark" || (choice === "system" && media.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

apply();
media.addEventListener("change", apply);

export function setTheme(next: ThemeChoice) {
  choice = next;
  writeJson(KEY, next);
  apply();
  listeners.forEach((l) => l());
}

export function useTheme(): ThemeChoice {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => choice,
  );
}

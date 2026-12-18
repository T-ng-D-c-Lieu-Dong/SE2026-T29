import { useSyncExternalStore } from "react";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
  };
}

/** The URL hash (`#/dat-lich`), following it as links change it. Pages are picked from the hash,
 * so a reload or the back button keeps the page without any server routes. */
export function useHash(): string {
  return useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => "",
  );
}

/** The parts of a hash: `#/benh-nhan/<id>` gives `["benh-nhan", "<id>"]`, `#/` gives none. */
export function hashParts(hash: string): string[] {
  return hash
    .replace(/^#\/?/, "")
    .split("/")
    .filter(Boolean)
    .map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    });
}

/** Opens a page by its hash, as a link would: for code that moves on after an action. */
export function goTo(hash: string): void {
  window.location.hash = hash;
}

import "@testing-library/jest-dom/vitest";
import { beforeEach } from "vitest";

// Pages follow the URL hash, and jsdom keeps it from one test to the next.
beforeEach(() => {
  window.location.hash = "";
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// A fresh module each time: the fallback id lives in module state.
async function loadIdentity() {
  vi.resetModules();
  return import("./identity");
}

describe("browserUserId", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("creates a random id once and keeps it in localStorage", async () => {
    const { browserUserId, USER_ID_STORAGE_KEY } = await loadIdentity();

    const first = browserUserId();

    expect(first).toMatch(UUID_V4);
    expect(browserUserId()).toBe(first);
    expect(window.localStorage.getItem(USER_ID_STORAGE_KEY)).toBe(first);
  });

  it("reuses the id stored by an earlier visit", async () => {
    const { browserUserId, USER_ID_STORAGE_KEY } = await loadIdentity();
    const stored = "0b5f7c2e-8d41-4c2a-9f3e-6a1b2c3d4e5f";
    window.localStorage.setItem(USER_ID_STORAGE_KEY, stored);

    expect(browserUserId()).toBe(stored);
  });

  it.each(["anonymous", "legacy_0001", "dev user"])(
    "replaces a stored %j with a fresh id",
    async (stored) => {
      const { browserUserId, USER_ID_STORAGE_KEY } = await loadIdentity();
      window.localStorage.setItem(USER_ID_STORAGE_KEY, stored);

      const id = browserUserId();

      expect(id).toMatch(UUID_V4);
      expect(window.localStorage.getItem(USER_ID_STORAGE_KEY)).toBe(id);
    },
  );

  it("builds a version 4 UUID where randomUUID is missing, as on plain HTTP", async () => {
    const realCrypto = globalThis.crypto;
    vi.stubGlobal("crypto", { getRandomValues: realCrypto.getRandomValues.bind(realCrypto) });
    const { browserUserId } = await loadIdentity();

    expect(browserUserId()).toMatch(UUID_V4);
  });

  it("keeps one id for the page when storage is blocked", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Storage is disabled", "SecurityError");
    });
    const { browserUserId } = await loadIdentity();

    const first = browserUserId();

    expect(first).toMatch(UUID_V4);
    expect(browserUserId()).toBe(first);
  });
});

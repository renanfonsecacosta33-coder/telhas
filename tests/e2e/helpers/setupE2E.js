import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeAll, vi } from "vitest";

let shimsInstalled = false;

export function installDomShims() {
  if (typeof window !== "undefined") {
    if (!window.matchMedia) {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: (query) => ({
          matches: false,
          media: String(query ?? ""),
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }),
      });
    }
  }

  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }

  if (typeof globalThis.IntersectionObserver === "undefined") {
    globalThis.IntersectionObserver = class IntersectionObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    };
  }

  if (typeof Element !== "undefined") {
    if (!Element.prototype.hasPointerCapture) {
      Element.prototype.hasPointerCapture = () => false;
    }
    if (!Element.prototype.setPointerCapture) {
      Element.prototype.setPointerCapture = () => {};
    }
    if (!Element.prototype.releasePointerCapture) {
      Element.prototype.releasePointerCapture = () => {};
    }
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = () => {};
    }
  }

  if (typeof window !== "undefined" && typeof window.PointerEvent === "undefined") {
    class MockPointerEvent extends window.MouseEvent {
      constructor(type, params = {}) {
        super(type, params);
        this.pointerId = params.pointerId ?? 1;
        this.pointerType = params.pointerType ?? "mouse";
        this.isPrimary = params.isPrimary ?? true;
      }
    }
    window.PointerEvent = MockPointerEvent;
    globalThis.PointerEvent = MockPointerEvent;
  }

  if (!shimsInstalled) {
    shimsInstalled = true;
    globalThis.fetch = vi.fn(async (input) => {
      const url = typeof input === "string" ? input : input?.url ?? "";
      if (url.includes("/favicon.png")) {
        return {
          ok: true,
          status: 200,
          text: async () => "",
          json: async () => ({}),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => "{}",
        json: async () => ({}),
      };
    });
  }
}

export async function resetE2EEnvironment() {
  cleanup();
  if (typeof document !== "undefined" && document.body) {
    document.body.style.pointerEvents = "";
    document.body.removeAttribute("data-scroll-locked");
  }
  if (typeof localStorage !== "undefined") {
    localStorage.clear();
  }
  if (typeof sessionStorage !== "undefined") {
    sessionStorage.clear();
  }
  if (typeof window !== "undefined") {
    window.history.pushState({}, "", "/");
  }
  try {
    const { queryClientInstance } = await import("@/lib/query-client");
    queryClientInstance?.clear();
  } catch {
    // Ignore if query-client is not loaded in a standalone helper check
  }
  try {
    const gp = await import("@/lib/gerencia/gerenciaPersistence");
    gp.resetEntidadesIndisponiveisCache?.();
  } catch {
    // Ignore if gerenciaPersistence is not loaded
  }
}

export function registerE2ELifecycleHooks() {
  beforeAll(() => {
    installDomShims();
  });

  afterEach(async () => {
    await resetE2EEnvironment();
  });
}

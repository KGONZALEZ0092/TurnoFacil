import { describe, expect, it, vi } from "vitest";
import { captureInstallPrompt, installState, isIos, promptInstall, subscribeInstall } from "./installPrompt";

function fakeWindow({ ua = "Mozilla/5.0 (Linux; Android 14)", touch = 5, standalone = false } = {}) {
  const target = new EventTarget();
  return Object.assign(target, {
    matchMedia: () => ({ matches: standalone }),
    navigator: { userAgent: ua, maxTouchPoints: touch },
  }) as unknown as Window;
}

describe("instalar la app", () => {
  it("detecta iPhone, iPad (también con UA de Mac) y no Android", () => {
    expect(isIos({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)", maxTouchPoints: 5 })).toBe(true);
    expect(isIos({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 5 })).toBe(true);
    expect(isIos({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 })).toBe(false);
    expect(isIos({ userAgent: "Mozilla/5.0 (Linux; Android 14)", maxTouchPoints: 5 })).toBe(false);
  });

  it("ya instalada (pantalla completa) no ofrece instalar", () => {
    expect(installState(fakeWindow({ standalone: true }))).toBe("installed");
    expect(installState(fakeWindow({ ua: "iPhone" }))).toBe("ios");
  });

  it("guarda el aviso del navegador, lo usa una vez y avisa a la UI", async () => {
    const win = fakeWindow();
    captureInstallPrompt(win);
    expect(installState(win)).toBe("unavailable");
    const onChange = vi.fn();
    const off = subscribeInstall(onChange);

    const ev = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: vi.fn(async () => undefined),
      userChoice: Promise.resolve({ outcome: "accepted" as const }),
    });
    win.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true); // sin barra automática del navegador
    expect(installState(win)).toBe("prompt");
    expect(await promptInstall()).toBe(true);
    expect(ev.prompt).toHaveBeenCalledOnce();
    expect(await promptInstall()).toBe(false);

    win.dispatchEvent(new Event("appinstalled"));
    expect(installState(win)).toBe("installed");
    expect(onChange).toHaveBeenCalled();
    off();
  });
});

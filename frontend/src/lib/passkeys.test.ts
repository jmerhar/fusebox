import { describe, expect, it, vi } from "vitest";
import { fakeAuthenticator } from "../testing";
import { errorMessage } from "./errors";
import { appAuthenticator, passkeysWork } from "./passkeys";

describe("passkeys", () => {
  it("work only in a secure context, at a name rather than an IP address", () => {
    expect(passkeysWork("localhost", true)).toBe(true);
    expect(passkeysWork("fusebox.home.example", true)).toBe(true);
    expect(passkeysWork("cafe", true)).toBe(true);
    expect(passkeysWork("fusebox.home.example", false)).toBe(false);
    expect(passkeysWork("127.0.0.1", true)).toBe(false);
    expect(passkeysWork("192.168.1.20", true)).toBe(false);
    expect(passkeysWork("[::1]", true)).toBe(false);
    expect(passkeysWork("fe80::1", true)).toBe(false);
  });

  it("are offered nowhere they cannot work", () => {
    const inner = fakeAuthenticator();
    expect(appAuthenticator(inner, { hostname: "localhost", secure: true }).supported()).toBe(true);
    expect(appAuthenticator(inner, { hostname: "127.0.0.1", secure: true }).supported()).toBe(false);
    expect(appAuthenticator(fakeAuthenticator({ supported: () => false }), { hostname: "localhost", secure: true }).supported()).toBe(false);
  });

  it("end a failed wait in the autofill as a dismissal, and pass on a failed request the person made", async () => {
    const refused = new DOMException("127.0.0.1 is an invalid domain", "SecurityError");
    const inner = fakeAuthenticator({ authenticate: vi.fn(async () => Promise.reject(refused)) });
    const authenticator = appAuthenticator(inner, { hostname: "localhost", secure: true });
    await expect(authenticator.authenticate({}, true)).rejects.toMatchObject({ name: "AbortError" });
    await expect(authenticator.authenticate({})).rejects.toBe(refused);
    expect(inner.authenticate).toHaveBeenCalledWith({}, true);
    const answered = appAuthenticator(fakeAuthenticator(), { hostname: "localhost", secure: true });
    expect(await answered.authenticate({}, true)).toEqual({ pressed: true });
  });

  it("explain what the browser refused in words", () => {
    expect(errorMessage(new DOMException("127.0.0.1 is an invalid domain", "SecurityError"))).toMatch(/^Passkeys cannot be used at this address/);
    expect(errorMessage(new DOMException("timed out", "NotAllowedError"))).toBe("The passkey request was cancelled or took too long; try again.");
    expect(errorMessage(new DOMException("x", "InvalidStateError"))).toBe("This device already has a passkey here.");
  });
});

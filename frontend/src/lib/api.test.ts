import { describe, expect, it, vi } from "vitest";
import { SITE, fakeApi, refuse } from "../testing";
import { Api, ApiError, Refusal, type SiteDocument } from "./api";
import { settings } from "./settings";

describe("Api", () => {
  it("names each endpoint the interface uses", async () => {
    const { api, calls } = fakeApi({});
    await api.setupState();
    await api.setUp({ name: "A", login: "a", password: "p" });
    await api.logIn("a", "p");
    await api.logOut();
    await api.me();
    await api.updateAccount({ name: "A" });
    await api.changePassword("old", "new");
    await api.passkeys();
    await api.passkeyOptions();
    await api.addPasskey("Phone", { id: "c" });
    await api.removePasskey(3);
    await api.sessions();
    await api.endSession(5);
    await api.passkeyLoginOptions();
    await api.passkeyLogIn({ id: "c" });
    await api.sites();
    await api.site(4);
    await api.createSite({ name: "Farm" });
    await api.updateSite(4, settings({ ...SITE, name: "Farm", revision: 2 }));
    await api.deleteSite(4);

    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      "GET /setup",
      "POST /setup",
      "POST /auth/login",
      "POST /auth/logout",
      "GET /auth/me",
      "PUT /account",
      "PUT /account/password",
      "GET /auth/passkeys",
      "POST /auth/passkeys/options",
      "POST /auth/passkeys",
      "DELETE /auth/passkeys/3",
      "GET /auth/sessions",
      "DELETE /auth/sessions/5",
      "POST /auth/passkey-login/options",
      "POST /auth/passkey-login",
      "GET /sites",
      "GET /sites/4",
      "POST /sites",
      "PUT /sites/4",
      "DELETE /sites/4",
    ]);
    expect(calls[6]!.body).toEqual({ current: "old", new: "new" });
  });
});

describe("Api refusals", () => {
  it("carries where an import's rule is broken, and each field FastAPI could not validate", async () => {
    const { api } = fakeApi({
      "POST /sites/import": { status: 422, body: { detail: "unknown_key", at: ["panels", 0, "rows", 1, "devices", 0, "supply"] } },
      "POST /sites": {
        status: 422,
        body: { detail: [{ type: "string_too_long", loc: ["body", "name"], msg: "String should have at most 200 characters" }, { loc: "odd" }] },
      },
      "GET /sites/3": refuse(404, "not_found"),
    });
    const imported = await api.importSite({} as SiteDocument).catch((failure: unknown) => failure);
    expect(imported).toBeInstanceOf(Refusal);
    expect(imported).toMatchObject({ status: 422, message: "unknown_key", at: ["panels", 0, "rows", 1, "devices", 0, "supply"], fields: [] });

    const created = await api.createSite({ name: "x" }).catch((failure: unknown) => failure);
    expect(created).toMatchObject({ status: 422, message: "invalid", at: null });
    expect((created as Refusal).fields).toEqual([{ path: ["name"], message: "String should have at most 200 characters" }]);

    const missing = await api.site(3).catch((failure: unknown) => failure);
    expect(missing).toBeInstanceOf(ApiError);
    expect(missing).not.toBeInstanceOf(Refusal);
    expect(missing).toMatchObject({ status: 404, message: "not_found" });
  });

  it("tells the app when a request is refused because the session has ended", async () => {
    const { api } = fakeApi({ "GET /sites": refuse(401, "not_authenticated"), "POST /auth/login": refuse(401, "invalid_login") });
    const signedOut = vi.fn();
    api.signedOut = signedOut;
    await expect(api.logIn("a", "b")).rejects.toThrow("invalid_login");
    expect(signedOut).not.toHaveBeenCalled();
    await expect(api.sites()).rejects.toThrow("not_authenticated");
    expect(signedOut).toHaveBeenCalledOnce();
  });

  it("leaves a refusal that is not JSON to the client", async () => {
    const api = new Api("/api", async () => new Response("<html>Bad gateway</html>", { status: 502, statusText: "Bad Gateway" }));
    await expect(api.sites()).rejects.toMatchObject({ status: 502, message: "Bad Gateway" });
  });
});

import { describe, expect, it } from "vitest";
import { SITE, fakeApi } from "../testing";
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

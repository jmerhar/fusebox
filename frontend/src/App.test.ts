import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, describe, expect, it } from "vitest";
import App from "./App.svelte";
import { DIAGRAM, DIAGRAM_SITE } from "./diagram-testing";
import { L7168, TWO_PANELS } from "./lib/print/testing";
import { appAuthenticator } from "./lib/passkeys";

/** A fake API for the whole app: `answers`, over a list of sites holding the sample site. */
const appApi = (answers: Parameters<typeof fakeApi>[0]) => fakeApi({ "GET /sites": [SITE], ...answers });
import { ME, SITE, SITE_DETAIL, change, fakeApi, fakeAuthenticator, refuse } from "./testing";

afterEach(() => {
  localStorage.clear();
  location.hash = "";
});

/** Open the navigation's menu whose button starts with `name`. */
const openMenu = async (name: string) => fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${name}`) }));

async function fill(label: string | RegExp, value: string): Promise<void> {
  await fireEvent.input(screen.getByLabelText(label), { target: { value } });
}

describe("starting", () => {
  it("asks for the first account on a new installation, and opens the sites once made", async () => {
    const { api, calls } = appApi({ "GET /setup": { required: true }, "POST /setup": ME, "GET /sites": [] });
    render(App, { api, authenticator: fakeAuthenticator() });

    await screen.findByRole("heading", { name: "Welcome" });
    await fill("Name", "Ana");
    await fill("Username", "ana");
    await fill(/^Password/, "correct horse battery");
    await fireEvent.submit((await screen.findByRole("button", { name: "Create the account" })).closest("form")!);

    expect(await screen.findByRole("heading", { name: "Sites" })).toBeInTheDocument();
    expect(calls.find((call) => call.path === "/setup" && call.method === "POST")!.body).toEqual({
      name: "Ana",
      login: "ana",
      password: "correct horse battery",
    });
  });

  it("logs in, and logs out again", async () => {
    const { api } = appApi({
      "GET /setup": { required: false },
      "GET /auth/me": refuse(401, "not_authenticated"),
      "POST /auth/login": ME,
      "GET /sites": [],
    });
    render(App, { api, authenticator: fakeAuthenticator() });

    await screen.findByRole("heading", { name: "Log in" });
    await fill("Username", "ana");
    await fill("Password", "correct horse battery");
    await fireEvent.submit(screen.getByRole("button", { name: "Log in" }).closest("form")!);
    expect(await screen.findByRole("heading", { name: "Sites" })).toBeInTheDocument();

    await openMenu("Ana");
    await fireEvent.click(screen.getByRole("button", { name: "Log out" }));
    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
  });

  it("offers a passkey after a password login on a device that can make one", async () => {
    const { api } = appApi({
      "GET /setup": { required: false },
      "GET /auth/me": refuse(401, "not_authenticated"),
      "POST /auth/login": ME,
      "GET /sites": [],
    });
    render(App, { api, authenticator: fakeAuthenticator({ builtIn: async () => true }) });

    await screen.findByRole("heading", { name: "Log in" });
    await fill("Username", "ana");
    await fill("Password", "correct horse battery");
    await fireEvent.submit(screen.getByRole("button", { name: "Log in" }).closest("form")!);

    expect(await screen.findByRole("button", { name: "Set it up" })).toBeInTheDocument();
  });

  it("opens straight away for a browser already logged in, and moves between pages", async () => {
    const { api } = appApi({ "GET /setup": { required: false }, "GET /auth/me": ME, "GET /sites": [], "GET /auth/passkeys": [] });
    render(App, { api, authenticator: fakeAuthenticator() });

    await screen.findByRole("heading", { name: "Sites" });
    // Away from a site, the navigation lists no pages.
    expect(within(screen.getByRole("navigation", { name: "Main navigation" })).queryAllByRole("link")).toEqual([]);
    await openMenu("Ana");
    await fireEvent.click(screen.getByRole("link", { name: "Account" }));
    expect(await screen.findByRole("heading", { name: "Account" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Ana/ })).toHaveClass("current");
    await fireEvent.click(screen.getByRole("link", { name: "Fusebox" }));
    expect(await screen.findByRole("heading", { name: "Sites" })).toBeInTheDocument();
  });

  it("opens a site's editor from the list, and goes back", async () => {
    const { api } = appApi({ "GET /setup": { required: false }, "GET /auth/me": ME, "GET /sites": [SITE], "GET /sites/3": SITE_DETAIL });
    render(App, { api, authenticator: fakeAuthenticator() });

    await fireEvent.click(await screen.findByRole("link", { name: "Farmhouse" }));
    expect(await screen.findByRole("heading", { name: "Farmhouse" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Panels" })).toHaveAttribute("aria-current", "page");
    // With one site there is no menu of sites; the brand goes to the list.
    expect(screen.queryByRole("button", { name: /Farmhouse/ })).toBeNull();
    await fireEvent.click(screen.getByRole("link", { name: "Fusebox" }));
    expect(await screen.findByRole("heading", { name: "Sites" })).toBeInTheDocument();
  });

  it("goes between sites from a menu named after the one shown, where there is more than one", async () => {
    const barn = { ...SITE, id: 4, name: "Barn" };
    const twin = { ...SITE, id: 5 };
    const { api } = appApi({
      "GET /setup": { required: false },
      "GET /auth/me": ME,
      "GET /sites": [SITE, barn, twin],
      "GET /sites/3": SITE_DETAIL,
    });
    location.hash = "#/sites/3";
    render(App, { api, authenticator: fakeAuthenticator() });
    // Two sites share a name, so each is told apart by its id.
    const menu = await screen.findByRole("button", { name: /^Farmhouse \(3\)/ });
    await fireEvent.click(menu);
    expect(menu).toHaveClass("current");
    const entries = [...document.querySelectorAll(".app-menu-panel a")].map((link) => [link.textContent?.trim(), link.getAttribute("href")]);
    expect(entries).toEqual([
      ["Farmhouse (3)", "#/sites/3"],
      ["Barn", "#/sites/4"],
      ["Farmhouse (5)", "#/sites/5"],
      ["All sites", "#/"],
    ]);
  });

  it("goes between a site's tabs, keeping the editor and what is selected", async () => {
    const { api, calls } = appApi({ "GET /setup": { required: false }, "GET /auth/me": ME, "GET /sites/3": SITE_DETAIL });
    location.hash = "#/sites/3?select=device:21";
    render(App, { api, authenticator: fakeAuthenticator() });
    const inspector = await screen.findByRole("complementary", { name: "Selected" });
    expect(await within(inspector).findByRole("heading", { name: "1 Kitchen" })).toBeInTheDocument();
    const fetched = () => calls.filter((call) => call.path === "/sites/3").length;
    const before = fetched();

    await fireEvent.click(screen.getByRole("link", { name: "Devices" }));
    expect(await screen.findByRole("heading", { name: "All devices" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Devices" })).toHaveAttribute("aria-current", "page");
    await waitFor(() => expect(location.hash).toBe("#/sites/3/devices?select=device:21"));
    // The devices list takes the page's width, with the selected device's row marked.
    expect(screen.queryByRole("complementary", { name: "Selected" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Edit 1 Kitchen in the drawing" }).closest("tr")).toHaveAttribute("aria-current", "true");
    await fireEvent.click(screen.getByRole("link", { name: "Equipment" }));
    expect(await screen.findByRole("heading", { name: "Supply equipment" })).toBeInTheDocument();
    expect(within(screen.getByRole("complementary", { name: "Selected" })).getByRole("heading", { name: "1 Kitchen" })).toBeInTheDocument();
    await fireEvent.click(screen.getByRole("link", { name: "Settings" }));
    expect(await screen.findByRole("heading", { name: "Change history" })).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Selected" })).not.toBeInTheDocument();
    expect(fetched()).toBe(before);
  });

  it("opens a site's wiring diagram from its page, and goes back", async () => {
    const { api } = appApi({
      "GET /setup": { required: false },
      "GET /auth/me": ME,
      "GET /sites/3": DIAGRAM_SITE,
      "GET /sites/3/diagram": DIAGRAM,
    });
    location.hash = "#/sites/3";
    render(App, { api, authenticator: fakeAuthenticator() });

    await fireEvent.click(await screen.findByRole("link", { name: "Diagram" }));
    expect(await screen.findByRole("group", { name: "Wiring diagram of Farmhouse" })).toBeInTheDocument();
    expect(location.hash).toBe("#/sites/3/diagram");
    expect(screen.getByRole("link", { name: "Diagram" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Diagram" })).toHaveAttribute("aria-current", "page");
    await fireEvent.click(screen.getByRole("link", { name: "Panels" }));
    expect(await screen.findByRole("region", { name: "Hall" })).toBeInTheDocument();
  });

  it("opens a site's door map from its page, and follows a new address for it", async () => {
    const { api } = appApi({
      "GET /setup": { required: false },
      "GET /auth/me": ME,
      "GET /sites/3": TWO_PANELS,
      "GET /templates": [L7168],
    });
    location.hash = "#/sites/3";
    render(App, { api, authenticator: fakeAuthenticator() });

    const link = await screen.findByRole("link", { name: "Door map" });
    expect(link).toHaveAttribute("href", "#/sites/3/map");
    await screen.findByRole("heading", { name: "Farmhouse" });
    location.hash = link.getAttribute("href")!;
    expect(await screen.findByRole("heading", { name: "Hall: circuit map" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Door map" })).toHaveAttribute("aria-current", "page");
    location.hash = "#/sites/3/map?cupboard=Shed";
    expect(await screen.findByRole("heading", { name: "Shed: circuit map" })).toBeInTheDocument();
  });

  it("opens the editor from a box of the wiring diagram with that device selected", async () => {
    const { api } = appApi({
      "GET /setup": { required: false },
      "GET /auth/me": ME,
      "GET /sites/3": DIAGRAM_SITE,
      "GET /sites/3/diagram": DIAGRAM,
    });
    location.hash = "#/sites/3/diagram";
    render(App, { api, authenticator: fakeAuthenticator() });

    const kitchen = await screen.findByRole("link", { name: /^Edit 1 · Kitchen/ });
    location.hash = kitchen.getAttribute("href")!;
    const inspector = await screen.findByRole("complementary", { name: "Selected" });
    const heading = await within(inspector).findByRole("heading", { name: "1 Kitchen" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.getByRole("link", { name: "Panels" })).toHaveAttribute("aria-current", "page");
  });

  it("keeps the print view's page size and the diagram's apart, each only while its page is open", async () => {
    const { api } = appApi({
      "GET /setup": { required: false },
      "GET /auth/me": ME,
      "GET /sites/3": DIAGRAM_SITE,
      "GET /sites/3/diagram": DIAGRAM,
      "GET /templates": [],
    });
    const rules = () => ({
      diagram: [...document.head.querySelectorAll("style[data-diagram-page]")].map((style) => style.textContent),
      print: document.head.querySelectorAll("style[data-print]").length,
    });
    location.hash = "#/sites/3/diagram";
    render(App, { api, authenticator: fakeAuthenticator() });
    await waitFor(() => expect(rules()).toEqual({ diagram: ["@page { size: A3 landscape; margin: 10mm; }"], print: 0 }));

    location.hash = "#/sites/3/stickers";
    await waitFor(() => expect(rules()).toEqual({ diagram: [], print: 1 }));
    location.hash = "#/sites/3/diagram";
    await waitFor(() => expect(rules()).toEqual({ diagram: ["@page { size: A3 landscape; margin: 10mm; }"], print: 0 }));
  });

  it("switches the theme from the account's menu", async () => {
    const { api } = appApi({ "GET /setup": { required: false }, "GET /auth/me": ME, "GET /sites": [] });
    render(App, { api, authenticator: fakeAuthenticator() });
    await openMenu("Ana");

    await fireEvent.click(screen.getByRole("button", { name: "Dark" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    await fireEvent.click(screen.getByRole("button", { name: "As the device" }));
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it("says why it could not start", async () => {
    const { api } = appApi({ "GET /setup": refuse(500, "boom") });
    render(App, { api, authenticator: fakeAuthenticator() });

    expect(await screen.findByRole("alert")).toHaveTextContent("The app could not start: Something went wrong (boom).");
  });

  it("logs in with a passkey, and sets one up when offered", async () => {
    const { api, calls } = appApi({
      "GET /setup": { required: false },
      "GET /auth/me": refuse(401, "not_authenticated"),
      "POST /auth/passkey-login/options": { challenge: "c" },
      "POST /auth/passkey-login": ME,
      "POST /auth/login": ME,
      "POST /auth/passkeys/options": { challenge: "r" },
      "POST /auth/passkeys": { id: 1, label: "Mac", created_at: "2026-10-18T14:05:00Z", last_used_at: null },
      "GET /sites": [],
    });
    const { unmount } = render(App, { api, authenticator: fakeAuthenticator() });
    await fireEvent.click(await screen.findByRole("button", { name: "Log in with a passkey" }));
    expect(await screen.findByRole("heading", { name: "Sites" })).toBeInTheDocument();
    expect(calls.find((call) => call.path === "/auth/passkey-login")!.body).toEqual({ credential: { pressed: true } });
    unmount();
    localStorage.clear();

    render(App, { api, authenticator: fakeAuthenticator({ builtIn: async () => true }) });
    await screen.findByRole("heading", { name: "Log in" });
    await fill("Username", "ana");
    await fill("Password", "correct horse battery");
    await fireEvent.submit(screen.getByRole("button", { name: "Log in" }).closest("form")!);
    await fireEvent.click(await screen.findByRole("button", { name: "Set it up" }));
    expect(await screen.findByText("Done: next time, log in with your passkey.")).toBeInTheDocument();
    expect(calls.some((call) => call.method === "POST" && call.path === "/auth/passkeys")).toBe(true);
  });

  it("logs out even when the server cannot be told", async () => {
    const { api } = appApi({
      "GET /setup": { required: false },
      "GET /auth/me": ME,
      "GET /sites": [],
      "POST /auth/logout": refuse(500, "boom"),
    });
    render(App, { api, authenticator: fakeAuthenticator() });
    await openMenu("Ana");
    await fireEvent.click(await screen.findByRole("button", { name: "Log out" }));
    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
  });

  it("says why setup or a login failed", async () => {
    const { api } = appApi({ "GET /setup": { required: true }, "POST /setup": refuse(409, "already_set_up") });
    const { unmount } = render(App, { api, authenticator: fakeAuthenticator() });
    await screen.findByRole("heading", { name: "Welcome" });
    await fireEvent.submit(screen.getByRole("button", { name: "Create the account" }).closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("The app is already set up; log in instead.");
    unmount();

    const login = appApi({
      "GET /setup": { required: false },
      "GET /auth/me": refuse(401, "not_authenticated"),
      "POST /auth/login": refuse(401, "invalid_login"),
    });
    render(App, { api: login.api, authenticator: fakeAuthenticator() });
    await screen.findByRole("heading", { name: "Log in" });
    await fireEvent.submit(screen.getByRole("button", { name: "Log in" }).closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("That username and password do not match.");
  });

  it("puts the passkey offer away, and explains a failed one", async () => {
    const { api } = appApi({
      "GET /setup": { required: false },
      "GET /auth/me": refuse(401, "not_authenticated"),
      "POST /auth/login": ME,
      "POST /auth/passkeys/options": refuse(400, "passkey_expired"),
      "GET /sites": [],
    });
    render(App, { api, authenticator: fakeAuthenticator({ builtIn: async () => true }) });
    await screen.findByRole("heading", { name: "Log in" });
    await fireEvent.submit(screen.getByRole("button", { name: "Log in" }).closest("form")!);
    await fireEvent.click(await screen.findByRole("button", { name: "Set it up" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That took too long; try again.");
    await fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Set it up" })).not.toBeInTheDocument());
  });
});

describe("addresses and sessions", () => {
  it("shows a page that says so for an address it does not have, with the way back", async () => {
    location.hash = "#/nowhere";
    const { api } = appApi({ "GET /setup": { required: false }, "GET /auth/me": ME, "GET /sites": [] });
    render(App, { api, authenticator: fakeAuthenticator() });
    expect(await screen.findByRole("heading", { level: 1, name: "Not found" })).toBeInTheDocument();
    expect(document.title).toBe("Not found · Fusebox");
    await fireEvent.click(screen.getByRole("link", { name: "All sites" }));
    location.hash = "#/";
    expect(await screen.findByRole("heading", { name: "Sites" })).toBeInTheDocument();
    expect(document.title).toBe("Sites · Fusebox");
  });

  it("names each page in the browser's title", async () => {
    location.hash = "#/sites/3";
    const { api } = appApi({ "GET /setup": { required: false }, "GET /auth/me": ME, "GET /sites/3": SITE_DETAIL, "GET /auth/passkeys": [], "GET /auth/sessions": [] });
    render(App, { api, authenticator: fakeAuthenticator() });
    await screen.findByRole("heading", { name: "Farmhouse" });
    expect(document.title).toBe("Farmhouse · Fusebox");
    location.hash = "#/account";
    await screen.findByRole("heading", { name: "Account" });
    expect(document.title).toBe("Account · Fusebox");
  });

  it("shows the login form when the session has ended, and the same page once logged in again", async () => {
    let ended = false;
    location.hash = "#/sites/3";
    const { api } = appApi({
      "GET /setup": { required: false },
      "GET /auth/me": ME,
      "GET /sites/3": () => (ended ? refuse(401, "not_authenticated") : SITE_DETAIL),
      "GET /sites/3/undo": [change({ id: 1, batch: "b1", entity: "panel", action: "create", after: { name: "Loft" } })],
      "POST /sites/3/undo": () => ((ended = true), refuse(401, "not_authenticated")),
      "POST /auth/login": () => ((ended = false), ME),
    });
    render(App, { api, authenticator: fakeAuthenticator() });
    await fireEvent.click(await screen.findByRole("button", { name: /^Undo/ }));
    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
    expect(document.querySelector("main")).not.toBeNull();
    expect(document.title).toBe("Log in · Fusebox");
    await fill("Username", "ana");
    await fill("Password", "correct horse battery");
    await fireEvent.submit(screen.getByRole("button", { name: "Log in" }).closest("form")!);
    expect(await screen.findByRole("heading", { name: "Farmhouse" })).toBeInTheDocument();
  });

  it("offers no passkey at an IP address, and says nothing when waiting in the autofill fails", async () => {
    const { api } = appApi({
      "GET /setup": { required: false },
      "GET /auth/me": refuse(401, "not_authenticated"),
      "POST /auth/passkey-login/options": { challenge: "c" },
    });
    const refusing = fakeAuthenticator({
      autofill: async () => true,
      authenticate: async () => Promise.reject(new DOMException("127.0.0.1 is an invalid domain", "SecurityError")),
    });
    const { unmount } = render(App, { api, authenticator: appAuthenticator(refusing, { hostname: "127.0.0.1", secure: true }) });
    await screen.findByRole("heading", { name: "Log in" });
    expect(screen.queryByRole("button", { name: "Log in with a passkey" })).not.toBeInTheDocument();
    unmount();

    render(App, { api, authenticator: appAuthenticator(refusing, { hostname: "localhost", secure: true }) });
    await screen.findByRole("button", { name: "Log in with a passkey" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

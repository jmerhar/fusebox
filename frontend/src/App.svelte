<script lang="ts">
  import { LoginForm, PasskeyOffer, SetupForm } from "@jmerhar/jigkit/auth/svelte";
  import { AppNav, type NavItem, type NavMenu, type NavSwitch } from "@jmerhar/jigkit/nav/svelte";
  import type { Authenticator } from "@jmerhar/jigkit/passkeys";
  import Cable from "@lucide/svelte/icons/cable";
  import CircleUser from "@lucide/svelte/icons/circle-user";
  import DoorOpen from "@lucide/svelte/icons/door-open";
  import Ellipsis from "@lucide/svelte/icons/ellipsis";
  import HousePlug from "@lucide/svelte/icons/house-plug";
  import LayoutPanelLeft from "@lucide/svelte/icons/layout-panel-left";
  import List from "@lucide/svelte/icons/list";
  import LogOut from "@lucide/svelte/icons/log-out";
  import Monitor from "@lucide/svelte/icons/monitor";
  import Moon from "@lucide/svelte/icons/moon";
  import Settings from "@lucide/svelte/icons/settings";
  import Sticker from "@lucide/svelte/icons/sticker";
  import Sun from "@lucide/svelte/icons/sun";
  import User from "@lucide/svelte/icons/user";
  import Workflow from "@lucide/svelte/icons/workflow";
  import { onMount } from "svelte";
  import { Api, ApiError, type Me, type Site as SiteRecord } from "./lib/api";
  import { errorMessage } from "./lib/errors";
  import { appAuthenticator, memory } from "./lib/passkeys";
  import { preferences } from "./lib/preferences.svelte";
  import { TABS, tabHref, type SiteTab } from "./lib/tabs";
  import { chooseTheme, type Theme } from "./lib/theme";
  import NotFound from "./components/NotFound.svelte";
  import Account from "./pages/Account.svelte";
  import Diagram from "./pages/Diagram.svelte";
  import Print from "./pages/Print.svelte";
  import Site from "./pages/Site.svelte";
  import Sites from "./pages/Sites.svelte";

  let { api = new Api(), authenticator = appAuthenticator() }: { api?: Api; authenticator?: Authenticator } = $props();

  /** What the app is showing. */
  let stage = $state<"loading" | "setup" | "login" | "ready" | "error">("loading");
  type Page =
    | { name: "sites" | "account" | "missing" }
    | { name: "site"; id: number; tab: "panels" | "devices" | "equipment" | "settings"; select: string | null }
    | { name: "print"; id: number; query: string }
    | { name: "diagram"; id: number };
  /**
   * The page shown, from the address: #/account, a site's tab at #/sites/<id>[/devices|/equipment|
   * /settings|/stickers|/map|/diagram], or the list of sites at #/ (or no address); anything else
   * is not a page here. The editor's tabs' addresses may name what to select:
   * #/sites/<id>?select=device:<id>. The stickers and the door map are the print view's, its query
   * saying what it shows: #/sites/<id>/stickers?test for a test print, and
   * #/sites/<id>/map for every cupboard's door map, ?cupboard=<name> for one.
   */
  function pageOf(hash: string): Page {
    if (hash === "" || hash === "#" || hash === "#/") return { name: "sites" };
    if (hash === "#/account") return { name: "account" };
    const site = /^#\/sites\/(\d+)(?:\/(devices|equipment|settings|stickers|map|diagram))?(?:\?(.*))?$/.exec(hash);
    if (!site) return { name: "missing" };
    const id = Number(site[1]);
    const query = site[3] ?? "";
    if (site[2] === "stickers") return { name: "print", id, query: new URLSearchParams(query).has("test") ? "view=test" : "" };
    if (site[2] === "map") return { name: "print", id, query: query ? `view=map&${query}` : "view=map" };
    if (site[2] === "diagram") return { name: "diagram", id };
    const tab = site[2] === "devices" || site[2] === "equipment" || site[2] === "settings" ? site[2] : "panels";
    return { name: "site", id, tab, select: new URLSearchParams(query).get("select") };
  }
  let page = $state<Page>(pageOf(location.hash));

  /** The site shown, by its id, on any of its pages; null on the other pages. */
  const siteId = $derived(page.name === "site" || page.name === "print" || page.name === "diagram" ? page.id : null);
  /** The site's page shown, whose tab is marked current. */
  const tab = $derived<SiteTab>(
    page.name === "site" ? page.tab : page.name === "print" ? (page.query.startsWith("view=map") ? "map" : "stickers") : "diagram",
  );
  /** The sites there are, for the menu that goes between them; fetched as a site is opened. */
  let sites = $state<SiteRecord[]>([]);
  const TAB_ICONS = { panels: LayoutPanelLeft, devices: List, equipment: Cable, stickers: Sticker, map: DoorOpen, diagram: Workflow, settings: Settings };

  // The list is fetched again whenever a site's page is opened, so a site added, renamed or
  // deleted meanwhile shows; a failed fetch leaves the menu as it was.
  $effect(() => {
    if (stage !== "ready" || siteId === null) return;
    api.sites().then(
      (fetched) => (sites = fetched),
      () => undefined,
    );
  });

  /** While a site is shown, its pages are the navigation's. */
  const navPages = $derived<NavItem[]>(
    siteId === null
      ? []
      : TABS.map((each) => ({ label: each.label, href: tabHref(siteId, each.tab), icon: TAB_ICONS[each.tab], current: each.tab === tab, tab: each.bar })),
  );
  /**
   * Where there is more than one site, a menu named after the one shown goes to another, or to
   * the list of them; each entry's words are its own, a repeated name followed by the site's id.
   */
  const navMenus = $derived.by<NavMenu[]>(() => {
    if (siteId === null || sites.length < 2) return [];
    const count = (name: string) => sites.filter((each) => each.name === name).length;
    const label = (site: SiteRecord) => (count(site.name) > 1 || site.name === "All sites" ? `${site.name} (${site.id})` : site.name);
    const shown = sites.find((each) => each.id === siteId);
    return [
      {
        label: shown ? label(shown) : "Sites",
        icon: HousePlug,
        items: [
          ...sites.map((site) => ({ label: label(site), href: `#/sites/${site.id}`, current: site.id === siteId })),
          { label: "All sites", href: "#/" },
        ],
      },
    ];
  });
  let me = $state<Me | null>(null);
  let problem = $state("");
  let offerPasskey = $state(false);

  /**
   * Show the login form after a request was refused because the session ended (logged out
   * elsewhere, or expired); the address is kept, so logging in again goes back to the same page.
   */
  function signedOut(): void {
    if (stage !== "ready") return;
    me = null;
    offerPasskey = false;
    stage = "login";
  }

  async function start(): Promise<void> {
    try {
      if ((await api.setupState()).required) {
        stage = "setup";
        return;
      }
      me = await api.me();
      stage = "ready";
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) stage = "login";
      else {
        problem = errorMessage(failure);
        stage = "error";
      }
    }
  }

  /** Show the app to the person who has just logged in or made the first account. */
  function loggedIn(): void {
    stage = "ready";
  }

  const switches = $derived<NavSwitch[]>([
    {
      label: "Theme",
      value: preferences.theme,
      options: [
        { value: "auto", label: "As the device", icon: Monitor },
        { value: "light", label: "Light", icon: Sun },
        { value: "dark", label: "Dark", icon: Moon },
      ],
      onchange: (value) => {
        preferences.theme = value as Theme;
        chooseTheme(preferences.theme);
      },
    },
  ]);

  async function logOut(): Promise<void> {
    await api.logOut().catch(() => undefined);
    me = null;
    offerPasskey = false;
    stage = "login";
  }

  onMount(() => {
    const follow = () => (page = pageOf(location.hash));
    addEventListener("hashchange", follow);
    api.signedOut = signedOut;
    void start();
    return () => removeEventListener("hashchange", follow);
  });
</script>

<svelte:head>
  {#if stage === "setup"}<title>Welcome · Fusebox</title>{:else if stage === "login"}<title>Log in · Fusebox</title>{/if}
</svelte:head>

{#if stage === "loading"}
  <main><p class="muted centre">Loading…</p></main>
{:else if stage === "error"}
  <main><p role="alert" class="alert bad centre">The app could not start: {problem}</p></main>
{:else if stage === "setup"}
  <main>
  <SetupForm
    labels={{
      heading: "Welcome",
      intro:
        "Make the first account. Whoever opens a new installation first makes it, so finish this before anyone else can reach the app.",
      name: "Name",
      login: "Username",
      password: "Password",
      passwordHint: "At least 10 characters.",
      submit: "Create the account",
      submitting: "Saving…",
    }}
    setUp={async (details) => {
      me = await api.setUp(details);
    }}
    {errorMessage}
    onDone={loggedIn}
  />
  </main>
{:else if stage === "login"}
  <main>
  <LoginForm
    title="Fusebox"
    labels={{
      heading: "Log in",
      login: "Username",
      password: "Password",
      submit: "Log in",
      submitting: "Logging in…",
      passkey: "Log in with a passkey",
      orPassword: "or with your password",
    }}
    logIn={async (login, password) => {
      me = await api.logIn(login, password);
    }}
    passkeys={{
      options: () => api.passkeyLoginOptions(),
      logIn: async (answer) => {
        me = await api.passkeyLogIn(answer);
      },
    }}
    {memory}
    {authenticator}
    {errorMessage}
    onDone={(outcome) => {
      offerPasskey = outcome.offerPasskey;
      loggedIn();
    }}
  />
  </main>
{:else if me}
  <AppNav
    brand="Fusebox"
    home="#/"
    pages={navPages}
    menus={navMenus}
    account={{
      name: me.name,
      icon: CircleUser,
      items: [{ label: "Account", href: "#/account", icon: User, current: page.name === "account" }],
      switches,
      logOut: { label: "Log out", icon: LogOut, onclick: () => void logOut() },
    }}
    labels={{ nav: "Main navigation", more: "More", moreIcon: Ellipsis }}
  />
  <main>
    <PasskeyOffer
      bind:open={offerPasskey}
      labels={{
        offer: "Log in with this device's fingerprint, face or screen lock next time?",
        done: "Done: next time, log in with your passkey.",
        accept: "Set it up",
        later: "Not now",
        close: "Close",
      }}
      registration={{ options: () => api.passkeyOptions(), add: (label, credential) => api.addPasskey(label, credential) }}
      {memory}
      {authenticator}
      {errorMessage}
    />
    {#if page.name === "sites"}
      <Sites {api} />
    {:else if page.name === "site"}
      {#key page.id}<Site {api} id={page.id} tab={page.tab} select={page.select} />{/key}
    {:else if page.name === "print"}
      {#key page.id}<Print {api} id={page.id} query={page.query} />{/key}
    {:else if page.name === "diagram"}
      {#key page.id}<Diagram {api} id={page.id} />{/key}
    {:else if page.name === "account"}
      <Account {api} {authenticator} bind:me={me} />
    {:else}
      <NotFound />
    {/if}
  </main>
{/if}

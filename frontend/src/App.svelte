<script lang="ts">
  import { LoginForm, PasskeyOffer, SetupForm } from "@jmerhar/jigkit/auth/svelte";
  import { AppNav, type NavSwitch } from "@jmerhar/jigkit/nav/svelte";
  import { browserAuthenticator, type Authenticator } from "@jmerhar/jigkit/passkeys";
  import CircleUser from "@lucide/svelte/icons/circle-user";
  import Ellipsis from "@lucide/svelte/icons/ellipsis";
  import LogOut from "@lucide/svelte/icons/log-out";
  import Monitor from "@lucide/svelte/icons/monitor";
  import Moon from "@lucide/svelte/icons/moon";
  import StickyNote from "@lucide/svelte/icons/sticky-note";
  import Sun from "@lucide/svelte/icons/sun";
  import User from "@lucide/svelte/icons/user";
  import { onMount } from "svelte";
  import { Api, ApiError, type Me } from "./lib/api";
  import { errorMessage } from "./lib/errors";
  import { memory } from "./lib/passkeys";
  import { preferences } from "./lib/preferences.svelte";
  import { chooseTheme, type Theme } from "./lib/theme";
  import Account from "./pages/Account.svelte";
  import Notes from "./pages/Notes.svelte";

  let { api = new Api(), authenticator = browserAuthenticator }: { api?: Api; authenticator?: Authenticator } =
    $props();

  /** What the app is showing. */
  let stage = $state<"loading" | "setup" | "login" | "ready" | "error">("loading");
  /** The page shown, from the address: #/account, or the notes. */
  const pageOf = (hash: string) => (hash === "#/account" ? "account" : "notes");
  let page = $state<"notes" | "account">(pageOf(location.hash));
  let me = $state<Me | null>(null);
  let problem = $state("");
  let offerPasskey = $state(false);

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
    void start();
    return () => removeEventListener("hashchange", follow);
  });
</script>

{#if stage === "loading"}
  <p class="muted centre">Loading…</p>
{:else if stage === "error"}
  <p role="alert" class="centre">The app could not start: {problem}</p>
{:else if stage === "setup"}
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
{:else if stage === "login"}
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
{:else if me}
  <AppNav
    brand="Fusebox"
    home="#/"
    pages={[{ label: "Notes", href: "#/", icon: StickyNote, current: page === "notes" }]}
    account={{
      name: me.name,
      icon: CircleUser,
      items: [{ label: "Account", href: "#/account", icon: User, current: page === "account" }],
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
    {#if page === "notes"}
      <Notes {api} />
    {:else}
      <Account {api} {authenticator} bind:me={me} />
    {/if}
  </main>
{/if}

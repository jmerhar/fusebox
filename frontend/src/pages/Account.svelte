<script lang="ts">
  import { PasskeyList } from "@jmerhar/jigkit/auth/svelte";
  import { deviceName, type Authenticator } from "@jmerhar/jigkit/passkeys";
  import { onMount, tick } from "svelte";
  import type { Api, Me, Passkey, SessionOut } from "../lib/api";
  import { errorMessage } from "../lib/errors";
  import { moment } from "../lib/format";
  import { LIMITS } from "../lib/limits";
  import { preferences } from "../lib/preferences.svelte";
  import { chooseTheme } from "../lib/theme";

  let { api, authenticator, me = $bindable() }: { api: Api; authenticator: Authenticator; me: Me } = $props();

  // The form starts from the account as it is, and is the person's to change from there.
  let name = $state(me.name);
  let current = $state("");
  let next = $state("");
  let passkeys = $state<Passkey[]>([]);
  let sessions = $state<SessionOut[]>([]);
  /** The heading of the logged-in browsers, which takes the focus from a button that goes. */
  let sessionsHeading = $state<HTMLElement>();
  let error = $state("");
  let notice = $state("");

  function done(text: string): void {
    error = "";
    notice = text;
  }

  function failed(failure: unknown): void {
    notice = "";
    error = errorMessage(failure);
  }

  async function save(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    try {
      me = await api.updateAccount({ name });
      done("Saved.");
    } catch (failure) {
      failed(failure);
    }
  }

  async function changePassword(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    try {
      await api.changePassword(current, next);
      current = next = "";
      done("Password changed; every other browser is logged out.");
    } catch (failure) {
      failed(failure);
    }
  }

  /** A logged-in browser in words: its kind of device and browser, from what it said it was. */
  function browser(session: SessionOut): string {
    const agent = session.user_agent;
    const name = /Edg\//.test(agent)
      ? "Edge"
      : /Firefox\//.test(agent)
        ? "Firefox"
        : /Chrome\//.test(agent)
          ? "Chrome"
          : /Safari\//.test(agent)
            ? "Safari"
            : "";
    const device = deviceName(agent, "");
    return [name, device].filter(Boolean).join(" on ") || "An unknown browser";
  }

  /** Log another browser out; the focus goes to the list's heading, since its button goes with it. */
  async function end(session: SessionOut): Promise<void> {
    try {
      await api.endSession(session.id);
      sessions = sessions.filter((each) => each.id !== session.id);
      done(`Logged out ${browser(session)}.`);
      await tick();
      sessionsHeading?.focus();
    } catch (failure) {
      failed(failure);
    }
  }

  onMount(async () => {
    try {
      [passkeys, sessions] = await Promise.all([api.passkeys(), api.sessions()]);
    } catch (failure) {
      failed(failure);
    }
  });
</script>

<svelte:head><title>Account · Fusebox</title></svelte:head>

<h1>Account</h1>
{#if error}<p role="alert" class="alert bad">{error}</p>{/if}
<p role="status" class:alert={notice !== ""} class:ok={notice !== ""}>{notice}</p>

<form class="card" onsubmit={save}>
  <label>Name<input bind:value={name} required maxlength={LIMITS.account.name} autocomplete="name" /></label>
  <div class="actions">
    <button type="submit">Save the name</button>
  </div>
</form>

<div class="card">
  <!-- Kept on this browser the moment it changes, apart from the account's own details. -->
  <label>
    Theme on this browser
    <select bind:value={preferences.theme} onchange={() => chooseTheme(preferences.theme)}>
      <option value="auto">As the device</option>
      <option value="light">Light</option>
      <option value="dark">Dark</option>
    </select>
  </label>
</div>

<h2>Password</h2>
<form class="card" onsubmit={changePassword}>
  <label>Current password<input type="password" bind:value={current} required autocomplete="current-password" /></label>
  <label>
    New password<input type="password" bind:value={next} required minlength="10" autocomplete="new-password" />
    <small>At least 10 characters.</small>
  </label>
  <div class="actions"><button type="submit">Change the password</button></div>
</form>

<h2>Passkeys</h2>
<p class="muted">Log in with your device's fingerprint, face or screen lock instead of your password.</p>
<PasskeyList
  bind:passkeys
  labels={{
    empty: "No passkeys yet.",
    add: "Add a passkey",
    remove: "Remove",
    added: "Passkey added.",
    unused: "Not used yet",
    lastUsed: (when) => `Last used ${when}`,
    labelPrompt: "Name this passkey",
    confirmRemove: "Remove this passkey? It will no longer log you in.",
  }}
  registration={{ options: () => api.passkeyOptions(), add: (label, credential) => api.addPasskey(label, credential) }}
  remove={(passkey) => api.removePasskey(passkey.id)}
  formatWhen={moment}
  {errorMessage}
  {authenticator}
/>

<h2 tabindex="-1" bind:this={sessionsHeading}>Logged-in browsers</h2>
<ul class="list">
  {#each sessions as session (session.id)}
    <li>
      <span class="what">
        <span>{browser(session)}</span>
        <small>Logged in {moment(session.created_at)}, last seen {moment(session.last_seen_at)}</small>
      </span>
      {#if session.current}
        <span class="tag accent">This browser</span>
      {:else}
        <button type="button" class="link" aria-label="Log out {browser(session)}, last seen {moment(session.last_seen_at)}" onclick={() => end(session)}
          >Log out</button
        >
      {/if}
    </li>
  {/each}
</ul>

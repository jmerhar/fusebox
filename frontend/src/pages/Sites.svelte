<script lang="ts">
  import { onMount } from "svelte";
  import { ApiError, type Api, type Site, type SiteUpdate } from "../lib/api";
  import { errorMessage } from "../lib/errors";
  import { moment } from "../lib/format";

  let { api, confirmDelete = (question: string) => confirm(question) }: {
    api: Api;
    confirmDelete?: (question: string) => boolean;
  } = $props();

  let sites = $state<Site[]>([]);
  let loaded = $state(false);
  let error = $state("");
  /** The name of the site being added. */
  let name = $state("");
  /** The site being renamed, and the name it is getting. */
  let renaming = $state<number | null>(null);
  let newName = $state("");
  let busy = $state(false);

  /** A site's settings as the API takes them back, with a new name, from the revision read. */
  function renamed(site: Site, to: string): SiteUpdate {
    const { phase_names, show_details, show_phase, show_rating, default_template_id, revision } = site;
    return { name: to, phase_names, show_details, show_phase, show_rating, default_template_id, revision };
  }

  /** Fetch the list of sites, or say why it could not be fetched. */
  async function load(): Promise<void> {
    try {
      sites = await api.sites();
    } catch (failure) {
      error = errorMessage(failure);
    } finally {
      loaded = true;
    }
  }

  /**
   * Run a change, then show the list as it now stands, or say why the change failed; a change
   * refused because the site changed meanwhile reloads the list, so a retry starts from it.
   */
  async function change(action: () => Promise<unknown>): Promise<void> {
    busy = true;
    error = "";
    try {
      await action();
      await load();
    } catch (failure) {
      if (failure instanceof ApiError && failure.message === "site_changed") await load();
      error = errorMessage(failure);
    } finally {
      busy = false;
    }
  }

  /** Add a site by the name typed, and clear the field. */
  async function add(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    await change(async () => {
      await api.createSite({ name });
      name = "";
    });
  }

  /** Open the rename form for `site`, starting from its name. */
  function startRenaming(site: Site): void {
    renaming = site.id;
    newName = site.name;
    error = "";
  }

  /** Save the new name, keeping the site's other settings. */
  async function rename(event: SubmitEvent, site: Site): Promise<void> {
    event.preventDefault();
    await change(async () => {
      await api.updateSite(site.id, renamed(site, newName));
      renaming = null;
    });
  }

  /** Delete a site with everything in it, once confirmed. */
  async function remove(site: Site): Promise<void> {
    if (!confirmDelete(`Delete ${site.name} with everything in it and its history? This cannot be undone.`)) return;
    await change(() => api.deleteSite(site.id));
  }

  onMount(load);
</script>

<h1>Sites</h1>
{#if error}<p role="alert">{error}</p>{/if}
<form class="card add" onsubmit={add}>
  <label>New site<input bind:value={name} required maxlength="200" placeholder="Name" /></label>
  <button type="submit" disabled={busy}>Add</button>
</form>
<ul class="list">
  {#each sites as site (site.id)}
    <li>
      {#if renaming === site.id}
        <form class="what" onsubmit={(event) => rename(event, site)}>
          <label>Name<input bind:value={newName} required maxlength="200" /></label>
          <div class="actions">
            <button type="submit" disabled={busy}>Save</button>
            <button type="button" class="secondary" onclick={() => (renaming = null)}>Cancel</button>
          </div>
        </form>
      {:else}
        <span class="what">
          <a href="#/sites/{site.id}"><strong>{site.name}</strong></a>
          <small>Changed {moment(site.updated_at)}</small>
        </span>
        <button type="button" class="link" onclick={() => startRenaming(site)}>Rename</button>
        <button type="button" class="link" onclick={() => remove(site)}>Delete</button>
      {/if}
    </li>
  {:else}
    {#if loaded}<li class="muted">No sites yet: add the installation you want to document.</li>{/if}
  {/each}
</ul>

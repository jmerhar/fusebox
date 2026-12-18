<script lang="ts">
  import { onMount } from "svelte";
  import { ApiError, type Api, type ImportResult, type Site, type SiteDocument, type SiteUpdate } from "../lib/api";
  import { saveFile } from "../lib/download";
  import { errorMessage } from "../lib/errors";
  import { moment } from "../lib/format";

  let {
    api,
    confirmDelete = (question: string) => confirm(question),
    download = saveFile,
  }: {
    api: Api;
    confirmDelete?: (question: string) => boolean;
    /** Saves a file on the person's device: its name and its text. */
    download?: (name: string, text: string) => void;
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
  /** The file chosen to import, the name to give its site instead of its own, and what the last import made. */
  let importing = $state<File | null>(null);
  let importName = $state("");
  let imported = $state<ImportResult | null>(null);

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

  /**
   * The name a site's export is saved under: its name in lower case without accents, its words
   * joined by hyphens.
   */
  function fileName(site: Site): string {
    const plain = site.name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
    const words = plain.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return `${words || "site"}.fusebox.json`;
  }

  /** Save a site's export as a file. */
  async function exportSite(site: Site): Promise<void> {
    error = "";
    try {
      download(fileName(site), JSON.stringify(await api.exportSite(site.id), null, 2));
    } catch (failure) {
      error = errorMessage(failure);
    }
  }

  /** The text as an exported document when it is a JSON object; the prototype's data file is not JSON. */
  function asDocument(text: string): SiteDocument | null {
    try {
      const parsed: unknown = JSON.parse(text);
      return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as SiteDocument) : null;
    } catch {
      return null;
    }
  }

  /**
   * Import the chosen file as a new site: an exported document as it is, anything else as the
   * prototype's data file, each under the name typed when there is one. Shows what it made and
   * what it could not carry over.
   */
  async function importFile(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    if (!importing) return;
    busy = true;
    error = "";
    imported = null;
    try {
      const text = await importing.text();
      const exported = asDocument(text);
      const name = importName.trim();
      imported = exported
        ? await api.importSite(name ? { ...exported, site: { ...exported.site, name } } : exported)
        : await api.importPrototype(text, name || undefined);
      importing = null;
      importName = "";
      form.reset();
      await load();
    } catch (failure) {
      error = `The file was not imported: ${errorMessage(failure)}`;
    } finally {
      busy = false;
    }
  }

  onMount(load);
</script>

<h1>Sites</h1>
{#if error}<p role="alert">{error}</p>{/if}
<form class="card add" onsubmit={add}>
  <label>New site<input bind:value={name} required maxlength="200" placeholder="Name" /></label>
  <button type="submit" disabled={busy}>Add</button>
</form>
<form class="card add" onsubmit={importFile}>
  <label>Import a site<input
      type="file"
      accept=".json,.js,application/json,text/javascript"
      required
      onchange={(event) => (importing = event.currentTarget.files?.[0] ?? null)}
    /></label>
  <label>Name of the new site<input bind:value={importName} maxlength="200" placeholder="As in the file" /></label>
  <button type="submit" disabled={busy || !importing}>Import</button>
</form>
{#if imported}
  <section class="card" aria-label="Import">
    <p role="status">
      Imported <a href="#/sites/{imported.site.id}">{imported.site.name}</a>{imported.report.length
        ? ". What could not be carried over, to set in the editor:"
        : "."}
    </p>
    {#if imported.report.length}
      <ul>
        {#each imported.report as line, index (index)}<li>{line}</li>{/each}
      </ul>
    {/if}
  </section>
{/if}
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
        <button type="button" class="link" onclick={() => exportSite(site)}>Export</button>
        <button type="button" class="link" onclick={() => startRenaming(site)}>Rename</button>
        <button type="button" class="link" onclick={() => remove(site)}>Delete</button>
      {/if}
    </li>
  {:else}
    {#if loaded}<li class="muted">No sites yet: add the installation you want to document.</li>{/if}
  {/each}
</ul>

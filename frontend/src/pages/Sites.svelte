<script lang="ts">
  import { onMount, tick } from "svelte";
  import { ApiError, type Api, type ImportResult, type Path, type Site, type SiteDocument } from "../lib/api";
  import { saveFile } from "../lib/download";
  import { errorMessage } from "../lib/errors";
  import { moment } from "../lib/format";
  import { DOCUMENT_VERSION, LIMITS } from "../lib/limits";
  import { documentPlace, prototypePlace } from "../lib/places";
  import { ChangeRunner } from "../lib/runner.svelte";
  import { settings } from "../lib/settings";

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
  /** Why the list could not be fetched, or an export made, as a sentence; empty when it could. */
  let error = $state("");
  /** What the last change did, said once it is done. */
  let notice = $state("");
  /** The name of the site being added. */
  let name = $state("");
  /** The site being renamed, and the name it is getting. */
  let renaming = $state<number | null>(null);
  let newName = $state("");
  /** The file chosen to import, the name to give its site instead of its own, and what the last import made. */
  let importing = $state<File | null>(null);
  let importName = $state("");
  let imported = $state<ImportResult | null>(null);
  /** The list's element, to find a site's controls in when the focus goes to one. */
  let list = $state<HTMLElement>();
  /** The new site's name field, which takes the focus when no site is left to give it. */
  let nameField = $state<HTMLInputElement>();

  /**
   * The changes, each followed by fetching the list again; a refusal because a site changed
   * meanwhile or is gone fetches it too, so a retry starts from it.
   */
  const changes = new ChangeRunner(async () => {
    sites = await api.sites();
  });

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

  /** Make a change through the runner, clearing what the last one said; answers true when it was made. */
  function change(action: () => Promise<unknown>, say?: (failure: unknown) => string): Promise<true | undefined> {
    error = "";
    notice = "";
    imported = null;
    return changes.run(async () => (await action(), true as const), { say });
  }

  /** Put the focus on `selector` within the list once it is drawn, or on the new site's name without one. */
  async function focusIn(selector: string | null): Promise<void> {
    await tick();
    ((selector && list?.querySelector<HTMLElement>(selector)) || nameField)?.focus();
  }

  /** Add a site by the name typed, and clear the field. */
  async function add(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (changes.busy) return;
    const adding = name;
    if (await change(() => api.createSite({ name: adding }))) {
      name = "";
      notice = `Added ${adding.trim()}.`;
    }
  }

  /** Open the rename form for `site`, starting from its name, with the focus in its field. */
  function startRenaming(site: Site): void {
    renaming = site.id;
    newName = site.name;
    error = "";
    notice = "";
    changes.dismiss();
    void tick().then(() => {
      const field = list?.querySelector<HTMLInputElement>(`#rename-field-${site.id}`);
      field?.focus();
      field?.select();
    });
  }

  /** Close the rename form, handing the focus back to the site's Rename button. */
  function stopRenaming(id: number): void {
    renaming = null;
    void focusIn(`#rename-${id}`);
  }

  /** Save the new name, keeping the site's other settings. */
  async function rename(event: SubmitEvent, site: Site): Promise<void> {
    event.preventDefault();
    if (changes.busy) return;
    if (await change(() => api.updateSite(site.id, settings(site, { name: newName })))) {
      notice = `Renamed ${site.name} to ${newName.trim()}.`;
      stopRenaming(site.id);
    }
  }

  /**
   * Delete a site with everything in it, once confirmed; the focus goes to the site after it in
   * the list, or the one before it, or the new site's name when none is left.
   */
  async function remove(site: Site): Promise<void> {
    if (changes.busy) return;
    if (!confirmDelete(`Delete ${site.name} with everything in it and its history? This cannot be undone.`)) return;
    const index = sites.findIndex((each) => each.id === site.id);
    if (await change(() => api.deleteSite(site.id))) {
      notice = `Deleted ${site.name}.`;
      const next = sites[Math.min(index, sites.length - 1)];
      await focusIn(next ? `#site-${next.id}` : null);
    }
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

  /** What a chosen file holds: an exported document, the prototype's data file, or why it cannot be imported. */
  type Reading = { document: SiteDocument } | { prototype: string } | { refused: string };

  /**
   * Read the text of a file to import: a JSON object is an exported document, refused here when
   * it is not one or was made by a newer version of fusebox; anything else goes to the API as
   * the prototype's data file, which is not JSON.
   */
  function read(text: string): Reading {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { prototype: text };
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return { prototype: text };
    const { format, version } = parsed as { format?: unknown; version?: unknown };
    if (format !== "fusebox-site") return { refused: errorMessage(new ApiError(422, "prototype_unreadable")) };
    if (typeof version === "number" && version > DOCUMENT_VERSION) {
      return { refused: "It was made by a newer version of fusebox; update this one to import it." };
    }
    return { document: parsed as SiteDocument };
  }

  /**
   * Import the chosen file as a new site: an exported document as it is, the prototype's data
   * file by its text, each under the name typed when there is one. Shows what it made and what
   * it could not carry over, or why it was refused and where in the file.
   */
  async function importFile(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    if (!importing || changes.busy) return;
    const reading = read(await importing.text());
    const name = importName.trim();
    if ("refused" in reading) {
      notice = "";
      imported = null;
      error = `The file was not imported: ${reading.refused}`;
      return;
    }
    const where = (path: Path) => ("document" in reading ? documentPlace(reading.document, path) : prototypePlace(path));
    let made: ImportResult | undefined;
    const done = await change(
      async () => {
        made =
          "document" in reading
            ? await api.importSite(name ? { ...reading.document, site: { ...reading.document.site, name } } : reading.document)
            : await api.importPrototype(reading.prototype, name || undefined);
      },
      (failure) => `The file was not imported: ${errorMessage(failure, where)}`,
    );
    if (done) {
      imported = made!;
      importing = null;
      importName = "";
      form.reset();
    }
  }

  onMount(load);
</script>

<svelte:head><title>Sites · Fusebox</title></svelte:head>

<h1>Sites</h1>
{#if error || changes.error}<p role="alert" class="alert bad">{error || changes.error}</p>{/if}
{#if changes.stale}
  <div role="alert" class="alert bad">
    <p>The list of sites could not be fetched again, so it may be out of date, and nothing can be changed until it is: {changes.stale}</p>
    <button type="button" class="secondary small" onclick={() => changes.retry()}>Fetch it again</button>
  </div>
{/if}
<div role="status">
  {#if notice}<p class="alert ok">{notice}</p>{/if}
  {#if imported}
    <section class="card" aria-label="Import">
      <p>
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
</div>
<form class="card add" onsubmit={add}>
  <label>New site<input bind:value={name} bind:this={nameField} required maxlength={LIMITS.site.name} placeholder="Name" /></label>
  <!-- Marked unavailable rather than disabled, so it keeps the focus while its change runs. -->
  <button type="submit" aria-disabled={changes.busy}>Add</button>
</form>
<form class="card add" onsubmit={importFile}>
  <label>Import a site<input
      type="file"
      accept=".json,.js,application/json,text/javascript"
      required
      onchange={(event) => (importing = event.currentTarget.files?.[0] ?? null)}
    /></label>
  <label>Name of the new site<input bind:value={importName} maxlength={LIMITS.site.name} placeholder="As in the file" /></label>
  <button type="submit" aria-disabled={changes.busy || !importing}>Import</button>
</form>
<ul class="list" bind:this={list}>
  {#each sites as site (site.id)}
    <li>
      {#if renaming === site.id}
        <form class="what" onsubmit={(event) => rename(event, site)}>
          <label>Name<input id="rename-field-{site.id}" bind:value={newName} required maxlength={LIMITS.site.name} /></label>
          <div class="actions">
            <button type="submit" aria-disabled={changes.busy}>Save</button>
            <button type="button" class="secondary" onclick={() => stopRenaming(site.id)}>Cancel</button>
          </div>
        </form>
      {:else}
        <span class="what">
          <a id="site-{site.id}" href="#/sites/{site.id}"><strong>{site.name}</strong></a>
          <small>Changed {moment(site.updated_at)}</small>
        </span>
        <button type="button" class="link" aria-label="Export {site.name}" onclick={() => exportSite(site)}>Export</button>
        <button type="button" class="link" id="rename-{site.id}" aria-label="Rename {site.name}" onclick={() => startRenaming(site)}
          >Rename</button
        >
        <button type="button" class="link" aria-label="Delete {site.name}" aria-disabled={changes.busy} onclick={() => remove(site)}
          >Delete</button
        >
      {/if}
    </li>
  {:else}
    {#if loaded}<li class="muted">No sites yet: add the installation you want to document.</li>{/if}
  {/each}
</ul>

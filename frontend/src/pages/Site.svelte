<!--
  The site editor: the panels drawn to scale beside an inspector that edits what is selected,
  adding panels, the table of every circuit, the site's supply equipment, its settings and its
  history, with undo.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import CircuitTable from "../components/CircuitTable.svelte";
  import Drawing from "../components/Drawing.svelte";
  import History from "../components/History.svelte";
  import Inspector from "../components/Inspector.svelte";
  import Nodes from "../components/Nodes.svelte";
  import SiteSettings from "../components/SiteSettings.svelte";
  import type { Api } from "../lib/api";
  import { SiteEditor } from "../lib/editor.svelte";

  let { api, id, confirmDelete = (question: string) => confirm(question) }: {
    api: Api;
    id: number;
    confirmDelete?: (question: string) => boolean;
  } = $props();

  // App keys this page by the site's id, so the editor is made once for the site it shows.
  const editor = $derived(new SiteEditor(api, id, confirmDelete));
  /** The name of the panel being added. */
  let panelName = $state("");
  /** The button that fetches the site again after a fetch failed. */
  let retry = $state<HTMLButtonElement>();

  // The editing parts are held out of reach while the site could not be fetched, which takes the
  // focus from whatever had it: it goes to the button that fetches the site again.
  $effect(() => {
    retry?.focus();
  });

  /** Add a panel by the name typed, and clear the field. */
  async function addPanel(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (editor.busy) return;
    if (await editor.addPanel(panelName)) panelName = "";
  }

  onMount(() => void editor.load());
</script>

<p><a href="#/">All sites</a> · <a href="#/sites/{id}/print">Print</a> · <a href="#/sites/{id}/diagram">Wiring diagram</a></p>
{#if editor.error}<p role="alert" class="alert bad editor-alert">{editor.error}</p>{/if}
{#if editor.stale}
  <div role="alert" class="alert bad editor-alert stale">
    <p>The site could not be fetched again, so what is shown may be out of date, and nothing can be changed until it is: {editor.stale}</p>
    <button type="button" class="secondary small" bind:this={retry} onclick={() => editor.retry()}>Fetch it again</button>
  </div>
{/if}
<p role="status" class="editor-alert" class:alert={editor.notice !== ""} class:ok={editor.notice !== ""}>{editor.notice}</p>
{#if editor.site}
  {@const site = editor.site}
  <!-- Out of reach while the site could not be fetched again, as its changes would be refused. -->
  <div class="held" inert={editor.stale !== ""}>
    <div class="site-head">
      <h1>{site.name}</h1>
      <!-- Marked unavailable rather than disabled, so it keeps the focus while its undo runs. -->
      <button type="button" class="secondary" aria-disabled={editor.busy} onclick={() => editor.busy || editor.undo()}>Undo</button>
    </div>
    <p class="muted">Phases {site.phase_names.join(", ")}</p>
    <div class="editor" aria-busy={editor.busy}>
      <div class="board">
        <Drawing {editor} />
        <form class="add" onsubmit={addPanel}>
          <label>New panel<input bind:value={panelName} required maxlength="100" placeholder="Name" /></label>
          <button type="submit" aria-disabled={editor.busy}>Add</button>
        </form>
      </div>
      <Inspector {editor} />
    </div>
    <CircuitTable {editor} />
    <Nodes {editor} />
    <SiteSettings {editor} />
  </div>
  <History {editor} />
{/if}

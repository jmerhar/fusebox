<!--
  The site editor: the panels drawn to scale beside an inspector that edits what is selected,
  adding panels, the table of every circuit, the site's supply equipment, its settings and its
  history, with undo. `select` is the address's `select` value ("device:20"), which a link such
  as a box of the wiring diagram uses to open the editor with that record selected.
-->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import CircuitTable from "../components/CircuitTable.svelte";
  import Drawing from "../components/Drawing.svelte";
  import History from "../components/History.svelte";
  import Inspector from "../components/Inspector.svelte";
  import Nodes from "../components/Nodes.svelte";
  import SiteSettings from "../components/SiteSettings.svelte";
  import type { Api } from "../lib/api";
  import { SiteEditor, selectionOf } from "../lib/editor.svelte";

  let { api, id, select = null, confirmDelete = (question: string) => confirm(question) }: {
    api: Api;
    id: number;
    select?: string | null;
    confirmDelete?: (question: string) => boolean;
  } = $props();

  // App keys this page by the site's id, so the editor is made once for the site it shows. It
  // reads the props untracked, so a new address for the same site (another `select`) keeps it.
  const editor = $derived(untrack(() => new SiteEditor(api, id, confirmDelete)));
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

  /** The address's `select` value already acted on, so fetching the site again after a change
   * does not select it again. */
  let opened: string | null = null;

  // What the address names is selected once the site is fetched, as a selection made in the
  // editor is: the inspector shows it and takes the focus. It is selected again only when the
  // address names something else.
  $effect(() => {
    if (editor.site && select !== opened) {
      opened = select;
      untrack(() => editor.open(selectionOf(select)));
    }
  });

  onMount(() => void editor.load());
</script>

<svelte:head>
  {#if editor.site}<title>{editor.site.name} · Fusebox</title>{/if}
</svelte:head>

<p><a href="#/">All sites</a> · <a href="#/sites/{id}/print">Print</a> · <a href="#/sites/{id}/diagram">Wiring diagram</a></p>
{#if editor.error}
  <div role="alert" class="alert bad editor-alert">
    <p>{editor.error}</p>
    {#if editor.repeatable}
      <button type="button" class="secondary small" aria-disabled={editor.busy} onclick={() => editor.busy || editor.again()}>Apply my change again</button>
    {/if}
  </div>
{/if}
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

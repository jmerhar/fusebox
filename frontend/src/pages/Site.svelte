<!--
  The site editor, in tabs: the panels drawn to scale with adding panels, or the site's supply
  equipment, each beside an inspector that edits what is selected; the table of every device, the
  full width of the page; or the site's settings and its history. What the last change did, and
  Undo and Redo, each naming what it does, float at the foot of the window. The selection is
  kept from tab to tab. `select` is the address's `select` value ("device:20"), which a link
  such as a box of the wiring diagram uses to open the editor with that record selected.
-->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import CircuitTable from "../components/CircuitTable.svelte";
  import Drawing from "../components/Drawing.svelte";
  import History from "../components/History.svelte";
  import Inspector from "../components/Inspector.svelte";
  import Nodes from "../components/Nodes.svelte";
  import NotFound from "../components/NotFound.svelte";
  import SiteSettings from "../components/SiteSettings.svelte";
  import type { Api } from "../lib/api";
  import { SiteEditor, selectionOf } from "../lib/editor.svelte";
  import { LIMITS } from "../lib/limits";
  import { tabHref } from "../lib/tabs";
  import Redo2 from "@lucide/svelte/icons/redo-2";
  import Undo2 from "@lucide/svelte/icons/undo-2";

  /** The editor's tabs. */
  type EditorTab = "panels" | "devices" | "equipment" | "settings";

  let { api, id, tab = "panels", select = null, confirmDelete = (question: string) => confirm(question) }: {
    api: Api;
    id: number;
    tab?: EditorTab;
    select?: string | null;
    confirmDelete?: (question: string) => boolean;
  } = $props();

  // App keys this page by the site's id, so the editor is made once for the site it shows. It
  // reads the props untracked, so a new address for the same site (another tab or `select`)
  // keeps it.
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

  // The address follows the selection, so it names what is selected (or nothing) and a link
  // copied from it opens the same. Replaced rather than pushed, so Back leaves the editor.
  $effect(() => {
    if (!editor.site) return;
    const selection = editor.selection;
    const query = selection && selection.kind !== "slot" ? `?select=${selection.kind}:${selection.id}` : "";
    const address = `${tabHref(id, tab)}${query}`;
    // Not over another page of a site, followed meanwhile, which is left for App to show.
    const path = location.hash.split("?")[0]!;
    if (path.startsWith("#/sites/") && path !== tabHref(id, tab)) return;
    if (location.hash !== address) history.replaceState(history.state, "", address);
  });

  // The settings tab has no inspector to take the focus at a hand-off, so the site's name takes it.
  $effect(() => {
    if (tab === "settings" && editor.handoffs > editor.handled) {
      editor.handled = editor.handoffs;
      untrack(() => heading?.focus({ preventScroll: true }));
    }
  });

  /**
   * The page's heading, the site's name, which takes the focus when Undo or Redo goes with
   * nothing left to do, without scrolling the page to it.
   */
  let heading = $state<HTMLElement>();

  /** Undo the last change; when that leaves nothing to undo, the button goes and the heading takes the focus. */
  async function undo(): Promise<void> {
    if (editor.busy) return;
    await editor.undo();
    if (typeof editor.undoable !== "string") heading?.focus({ preventScroll: true });
  }

  /** Redo the change undone last; when that leaves nothing to redo, the button goes and the heading takes the focus. */
  async function redo(): Promise<void> {
    if (editor.busy) return;
    await editor.redo();
    if (typeof editor.redoable !== "string") heading?.focus({ preventScroll: true });
  }

  /** The field for a new panel's name, which the skip past the drawing hands the focus to. */
  let panelField = $state<HTMLInputElement>();

  onMount(() => void editor.load());
</script>

<svelte:head>
  {#if editor.site}<title>{editor.site.name} · Fusebox</title>{/if}
</svelte:head>

{#if editor.gone}
  <NotFound message="There is no site here: it may have been deleted." />
{:else}
{#if editor.site}<h1 tabindex="-1" bind:this={heading}>{editor.site.name}</h1>{/if}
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
<!-- What the last change did, and undoing or redoing it, at the foot of the window, so none of it moves the page. -->
<div class="floating">
  <p role="status" class="editor-notice" class:alert={editor.notice !== ""} class:ok={editor.notice !== ""}>{editor.notice}</p>
  {#if typeof editor.undoable === "string" && editor.stale === ""}
    <!-- Marked unavailable rather than disabled, so it keeps the focus while its undo runs. -->
    <button
      type="button"
      class="secondary undo"
      title="Undo: {editor.undoable}"
      aria-label="Undo: {editor.undoable}"
      aria-disabled={editor.busy}
      onclick={undo}><Undo2 aria-hidden="true" /><span>Undo</span><span class="undo-what">{editor.undoable}</span></button
    >
  {/if}
  {#if typeof editor.redoable === "string" && editor.stale === ""}
    <button
      type="button"
      class="secondary undo"
      title="Redo: {editor.redoable}"
      aria-label="Redo: {editor.redoable}"
      aria-disabled={editor.busy}
      onclick={redo}><Redo2 aria-hidden="true" /><span>Redo</span><span class="undo-what">{editor.redoable}</span></button
    >
  {/if}
</div>
{#if editor.site}
  {@const site = editor.site}
  <!-- Out of reach while the site could not be fetched again, as its changes would be refused. -->
  <div class="held" inert={editor.stale !== ""} aria-busy={editor.busy}>
    {#if tab === "settings"}
      <SiteSettings {editor} />
    {:else if tab === "devices"}
      <CircuitTable {editor} />
    {:else}
      <div class="editor">
        <div class="board">
          {#if tab === "panels"}
            <p class="muted">Phases {site.phase_names.join(", ")}</p>
            <button type="button" class="skip secondary small" onclick={() => panelField?.focus()}>Skip past the drawing</button>
            <Drawing {editor} />
            <form class="add" onsubmit={addPanel}>
              <label
                >New panel<input bind:this={panelField} bind:value={panelName} required maxlength={LIMITS.panel.name} placeholder="Name" /></label
              >
              <button type="submit" aria-disabled={editor.busy}>Add</button>
            </form>
          {:else}
            <Nodes {editor} />
          {/if}
        </div>
        <Inspector {editor} />
      </div>
    {/if}
  </div>
  {#if tab === "settings"}<History {editor} />{/if}
{/if}
{/if}

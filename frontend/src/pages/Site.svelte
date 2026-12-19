<!--
  The site editor, in tabs: the panels drawn to scale with adding panels, the table of every
  device, or the site's supply equipment, each beside an inspector that edits what is selected;
  or the site's settings and its history. Undo, in the head, names what it reverts. The selection
  is kept from tab to tab. `select` is the address's `select` value ("device:20"), which a link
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
  import SiteHeader, { TABS } from "../components/SiteHeader.svelte";
  import SiteSettings from "../components/SiteSettings.svelte";
  import type { Api } from "../lib/api";
  import { SiteEditor, selectionOf } from "../lib/editor.svelte";
  import { LIMITS } from "../lib/limits";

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
    const address = `#/sites/${id}${TABS.find((each) => each.tab === tab)!.path}${query}`;
    if (location.hash !== address) history.replaceState(history.state, "", address);
  });

  /** The editor's hand-offs of the focus already acted on here. */
  let handed = untrack(() => editor.handoffs);
  // The settings tab has no inspector to take the focus at a hand-off, so the site's name takes it.
  $effect(() => {
    if (editor.handoffs > handed) {
      handed = editor.handoffs;
      if (tab === "settings") untrack(() => document.querySelector<HTMLElement>(".site-header h1")?.focus());
    }
  });

  /** Undo's words: what it reverts, as far as that is known. */
  const undoText = $derived(
    editor.undoable === null ? "Nothing to undo" : editor.undoable ? `Undo: ${editor.undoable}` : "Undo the last change",
  );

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
{#if editor.site}
  <SiteHeader {id} name={editor.site.name} current={tab}>
    {#snippet actions()}
      <!-- Marked unavailable rather than disabled, so it keeps the focus while its undo runs. -->
      <button
        type="button"
        class="secondary undo"
        title={undoText}
        aria-label={undoText}
        aria-disabled={editor.busy || editor.stale !== "" || editor.undoable === null}
        onclick={() => editor.busy || editor.stale !== "" || editor.undoable === null || editor.undo()}
        >Undo{#if editor.undoable}<span class="undo-what">: {editor.undoable}</span>{/if}</button
      >
    {/snippet}
  </SiteHeader>
{/if}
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
<p role="status" class="editor-notice" class:alert={editor.notice !== ""} class:ok={editor.notice !== ""}>{editor.notice}</p>
{#if editor.site}
  {@const site = editor.site}
  <!-- Out of reach while the site could not be fetched again, as its changes would be refused. -->
  <div class="held" inert={editor.stale !== ""} aria-busy={editor.busy}>
    {#if tab === "settings"}
      <SiteSettings {editor} />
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
          {:else if tab === "devices"}
            <CircuitTable {editor} />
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

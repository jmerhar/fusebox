<!--
  The site editor: the panels drawn to scale beside an inspector that edits what is selected,
  adding panels, the table of every circuit, and the site's supply equipment.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import CircuitTable from "../components/CircuitTable.svelte";
  import Drawing from "../components/Drawing.svelte";
  import Inspector from "../components/Inspector.svelte";
  import type { Api } from "../lib/api";
  import { SiteEditor } from "../lib/editor.svelte";
  import { NODE_KINDS } from "../lib/words";

  let { api, id, confirmDelete = (question: string) => confirm(question) }: {
    api: Api;
    id: number;
    confirmDelete?: (question: string) => boolean;
  } = $props();

  // App keys this page by the site's id, so the editor is made once for the site it shows.
  const editor = $derived(new SiteEditor(api, id, confirmDelete));
  /** The name of the panel being added. */
  let panelName = $state("");

  /** Add a panel by the name typed, and clear the field. */
  async function addPanel(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (await editor.addPanel(panelName)) panelName = "";
  }

  onMount(() => void editor.load());
</script>

<p><a href="#/">All sites</a></p>
{#if editor.error}<p role="alert" class="alert bad editor-alert">{editor.error}</p>{/if}
{#if editor.site}
  {@const site = editor.site}
  <h1>{site.name}</h1>
  <p class="muted">Phases {site.phase_names.join(", ")}</p>
  <div class="editor">
    <div class="board">
      <Drawing {editor} />
      <form class="add" onsubmit={addPanel}>
        <label>New panel<input bind:value={panelName} required maxlength="100" placeholder="Name" /></label>
        <button type="submit" disabled={editor.busy}>Add</button>
      </form>
    </div>
    <Inspector {editor} />
  </div>
  <CircuitTable {editor} />
  {#if site.nodes.length > 0}
    <h2>Supply</h2>
    <ul class="list">
      {#each site.nodes as node (node.id)}
        <li><span class="what">{node.name || NODE_KINDS[node.kind]}{#if node.name}<small>{NODE_KINDS[node.kind]}</small>{/if}</span></li>
      {/each}
    </ul>
  {/if}
{/if}

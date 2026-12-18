<!--
  The site editor: the panels drawn to scale beside an inspector of what is selected, and the
  site's supply equipment.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import Drawing from "../components/Drawing.svelte";
  import Inspector from "../components/Inspector.svelte";
  import type { Api } from "../lib/api";
  import { SiteEditor } from "../lib/editor.svelte";
  import { NODE_KINDS } from "../lib/words";

  let { api, id }: { api: Api; id: number } = $props();

  // App keys this page by the site's id, so the editor is made once for the site it shows.
  const editor = $derived(new SiteEditor(api, id));

  onMount(() => void editor.load());
</script>

<p><a href="#/">All sites</a></p>
{#if editor.error}<p role="alert">{editor.error}</p>{/if}
{#if editor.site}
  {@const site = editor.site}
  <h1>{site.name}</h1>
  <p class="muted">Phases {site.phase_names.join(", ")}</p>
  <div class="editor">
    <div class="board">
      <Drawing {editor} />
    </div>
    <Inspector {editor} />
  </div>
  {#if site.nodes.length > 0}
    <h2>Supply</h2>
    <ul class="list">
      {#each site.nodes as node (node.id)}
        <li><span class="what">{node.name || NODE_KINDS[node.kind]}{#if node.name}<small>{NODE_KINDS[node.kind]}</small>{/if}</span></li>
      {/each}
    </ul>
  {/if}
{/if}

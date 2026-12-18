<script lang="ts">
  import { onMount } from "svelte";
  import type { Api, Device, SiteDetail } from "../lib/api";
  import { errorMessage } from "../lib/errors";
  import { DEVICE_KINDS, NODE_KINDS } from "../lib/words";

  let { api, id }: { api: Api; id: number } = $props();

  let site = $state<SiteDetail | null>(null);
  let error = $state("");

  /** A row's devices, left to right: the API lists them in rail order. */
  const devicesOn = (detail: SiteDetail, rowId: number): Device[] => detail.devices.filter((device) => device.row_id === rowId);

  /** What a device is, after its label: its name when the label is not already it, kind, rating. */
  function describe(device: Device): string {
    const name = device.name && device.name !== device.display_label ? device.name : "";
    return [name, DEVICE_KINDS[device.kind], device.rating].filter(Boolean).join(" · ");
  }

  onMount(async () => {
    try {
      site = await api.site(id);
    } catch (failure) {
      error = errorMessage(failure);
    }
  });
</script>

<p><a href="#/">All sites</a></p>
{#if error}<p role="alert">{error}</p>{/if}
{#if site}
  <h1>{site.name}</h1>
  <p class="muted">Phases {site.phase_names.join(", ")}</p>
  {#each site.panels as panel (panel.id)}
    <section class="card" aria-label={panel.name}>
      <h2>{panel.name}</h2>
      {#if panel.needs_warning}
        <p class="warning">A second power source is behind this panel: parts of it can be live with its supply switched off.</p>
      {/if}
      {#each panel.rows as row, index (row.id)}
        <h3>Row {index + 1} <small>{row.modules} modules</small></h3>
        <ul class="list outline">
          {#each devicesOn(site, row.id) as device (device.id)}
            <li>
              <span class="band" style:background={device.group_colour ?? "transparent"} aria-hidden="true"></span>
              <strong class="label">{device.display_label}</strong>
              <span class="what">{describe(device)}</span>
              {#if device.site_phase}<span class="phase" title="Phase in the site's terms">{device.site_phase}</span>{/if}
            </li>
          {:else}
            <li class="muted">Nothing on this row yet.</li>
          {/each}
        </ul>
      {:else}
        <p class="muted">No rows yet.</p>
      {/each}
    </section>
  {:else}
    <p class="muted">No panels yet.</p>
  {/each}
  {#if site.nodes.length > 0}
    <h2>Supply</h2>
    <ul class="list">
      {#each site.nodes as node (node.id)}
        <li><span class="what">{node.name || NODE_KINDS[node.kind]}{#if node.name}<small>{NODE_KINDS[node.kind]}</small>{/if}</span></li>
      {/each}
    </ul>
  {/if}
{/if}

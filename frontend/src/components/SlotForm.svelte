<!--
  Adding a device at the selected free module: what it is, how many modules it takes (no more
  than are free from there), its poles, rating and name.
-->
<script lang="ts">
  import type { Device } from "../lib/api";
  import { newDevice } from "../lib/bodies";
  import { freeRun } from "../lib/drawing";
  import type { RowPlace, SiteEditor } from "../lib/editor.svelte";
  import { LIMITS } from "../lib/limits";
  import { DEVICE_KINDS } from "../lib/words";

  let { editor, place, position }: { editor: SiteEditor; place: RowPlace; position: number } = $props();

  const room = $derived(freeRun(place.row, editor.devicesOn(place.row.id), position));
  let kind = $state<Device["kind"]>("breaker");
  let span = $state(1);
  let poles = $state(1);
  let rating = $state("");
  let name = $state("");

  /** Put the device on the row. */
  async function add(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (editor.busy) return;
    await editor.addDevice(newDevice({ row_id: place.row.id, position, kind, span, poles, rating, name }));
  }
</script>

<form class="stack-form" onsubmit={add}>
  <label
    >Kind
    <select bind:value={kind}>
      {#each Object.entries(DEVICE_KINDS) as [value, word] (value)}<option {value}>{word}</option>{/each}
    </select>
  </label>
  <div class="field-row">
    <label>Modules wide<input type="number" min="1" max={room} required bind:value={span} /></label>
    <label
      >Poles
      <select bind:value={poles}>
        {#each [1, 2, 3, 4] as value (value)}<option {value}>{value}</option>{/each}
      </select>
    </label>
    <label class="grow">Rating<input maxlength={LIMITS.device.rating} placeholder="B16" bind:value={rating} /></label>
  </div>
  <label>Name<input maxlength={LIMITS.device.name} bind:value={name} /></label>
  <button type="submit" aria-disabled={editor.busy}>Add the device</button>
</form>

<!--
  One device's label in a row's strip, drawn in millimetres as it prints: the coloured band with
  its number, the name and details fitted to what room is left, and the rating and phase at the
  foot. It is a button that selects the device.
-->
<script lang="ts">
  import type { LabelFace } from "../lib/drawing";
  import { fit } from "../lib/fit";

  let {
    face,
    left,
    title,
    selected,
    onselect,
  }: { face: LabelFace; left: number; title: string; selected: boolean; onselect: () => void } = $props();

  let box = $state<HTMLElement>();

  // Refit whenever the text or the room for it changes.
  $effect(() => {
    void [face.name, face.details, face.base, face.width, face.bandHeight];
    if (box) fit(box);
  });
</script>

<button
  type="button"
  class="lbl"
  class:v={face.vertical}
  class:selected
  style:left="{left}mm"
  style:width="{face.width}mm"
  aria-pressed={selected}
  aria-label={title}
  onclick={onselect}
>
  <span
    class="bd"
    style:height="{face.bandHeight}mm"
    style:font-size="{(face.bandHeight * 0.62).toFixed(2)}mm"
    style:background={face.colour}
    style:color={face.ink}
  >
    {face.band}{#if face.tag}<span class="tag-rcd">{face.tag}</span>{/if}
  </span>
  <span class="fit" data-base={face.base.toFixed(2)} bind:this={box}>
    <span class="nm">{face.name}</span>
    {#if face.details}<span class="dt">{face.details}</span>{/if}
  </span>
  {#if face.foot}
    <span
      class="ft"
      style:height="{face.footHeight}mm"
      style:line-height="{face.footHeight}mm"
      style:font-size="{(face.footHeight * 0.66).toFixed(2)}mm">{face.foot}</span
    >
  {/if}
</button>

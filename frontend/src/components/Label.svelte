<!--
  One device's label in a row's strip, drawn in millimetres as it prints: the coloured band with
  its number, the name and details fitted to what room is left, and the rating and phase at the
  foot, the band's and foot's lines shrunk to their width. It is a button that selects the device.
-->
<script lang="ts">
  import { LINE_MIN_MM, type LabelFace } from "../lib/drawing";
  import { fit, fitLine } from "../lib/fit";

  let {
    face,
    left,
    title,
    selected,
    onselect,
  }: { face: LabelFace; left: number; title: string; selected: boolean; onselect: () => void } = $props();

  let box = $state<HTMLElement>();
  let band = $state<HTMLElement>();
  let foot = $state<HTMLElement>();

  // Refit whenever the text or the room for it changes.
  $effect(() => {
    void [face.name, face.details, face.base, face.width, face.bandHeight];
    if (box) fit(box);
  });
  $effect(() => {
    void [face.band, face.tag, face.bandFont, face.width];
    if (band) fitLine(band);
  });
  $effect(() => {
    void [face.foot, face.footFont, face.width];
    if (foot) fitLine(foot);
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
    class="bd fit-line"
    data-base={face.bandFont.toFixed(2)}
    data-min={LINE_MIN_MM}
    data-part="band"
    bind:this={band}
    style:height="{face.bandHeight}mm"
    style:font-size="{face.bandFont.toFixed(2)}mm"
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
      class="ft fit-line"
      data-base={face.footFont.toFixed(2)}
      data-min={LINE_MIN_MM}
      data-part="foot"
      bind:this={foot}
      style:height="{face.footHeight}mm"
      style:font-size="{face.footFont.toFixed(2)}mm"
      style:line-height="{face.footHeight}mm">{face.foot}</span
    >
  {/if}
</button>

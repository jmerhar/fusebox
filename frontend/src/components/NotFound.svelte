<!--
  A page for an address that names nothing here: one the app does not have, or a site that is
  not here (deleted, or never made), with the way back to the list of sites.
-->
<script lang="ts">
  let { message = "There is no page at this address." }: { message?: string } = $props();
</script>

<svelte:head><title>Not found · Fusebox</title></svelte:head>

<h1>Not found</h1>
<p>{message}</p>
<p><a href="#/">All sites</a></p>

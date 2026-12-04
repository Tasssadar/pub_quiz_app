<script setup lang="ts">
  defineProps<{ message: string; overview: string }>()
</script>

<template lang="pug">
section.home(aria-labelledby="route-error-title")
  h1#route-error-title.view-heading Stránka není dostupná
  p.status-message.error(role="alert") {{ message }}
  UButton.button(type="button", color="neutral", variant="outline", :to="overview") Přehled kol
</template>

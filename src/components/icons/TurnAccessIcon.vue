<template>
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path v-if="mode === 'danger-full-access'" d="m12 3 8 3v6c0 4.5-3.5 7.5-8 9-4.5-1.5-8-4.5-8-9V6zM12 8v4m0 4h.01" />
    <path v-else-if="mode === 'read-only'" d="M2 12q10-15 20 0-10 15-20 0zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0" />
    <path v-else d="M7 13V5.5a1.5 1.5 0 0 1 3 0V11 3.5a1.5 1.5 0 0 1 3 0V11 5a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v6a7 7 0 0 1-12.5 4.3L3 13a1.6 1.6 0 0 1 2.5-2z" />
  </svg>
</template>

<script setup lang="ts">
defineProps<{ mode: string }>()
</script>

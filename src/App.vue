<script setup>
import StaffPage from './StaffPage.vue'
import VisitorPage from './VisitorPage.vue'

// Two pages: /staff for a guide or a partner shop's staff, and every other address for visitors.
const staff = /^\/staff\/?$/.test(location.pathname)
</script>

<template>
  <StaffPage v-if="staff" />
  <VisitorPage v-else />
</template>

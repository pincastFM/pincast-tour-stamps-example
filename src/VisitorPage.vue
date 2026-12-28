<script setup>
import { computed, onMounted, ref } from 'vue'
import { Tabletop, createTabletop } from '@pincast/placecard-kit/vue'
import { STAMP_MINUTES } from '../shared/app.js'
import { sendStamp } from './api.js'
import { config, source } from './tabletop.js'

// A stamp's QR code opens /stamp?t=<token>. The page takes the token out of the address bar at once, so a
// reload or a shared screenshot doesn't carry it, and sends it to the server.
const token = /^\/stamp\/?$/.test(location.pathname) ? new URLSearchParams(location.search).get('t') ?? '' : null
if (token !== null) history.replaceState(null, '', '/')

const tabletop = createTabletop(config)
const note = computed(() => {
  if (tabletop.error.value) return tabletop.error.value.message || String(tabletop.error.value)
  if (source.value === 'sample') return 'Sample cards. Run npm run setup to record real collects.'
  if (source.value === 'live') return 'Live from the Pincast API: the stamps collected on this phone.'
  return 'Loading the cards.'
})

// The stamp's answer: null on the tour's front page, { busy } while the server checks it, then the server's body.
const stamp = ref(token === null ? null : { busy: true })

// The cards' first answer sets this phone's guest cookie, and a stamp without one is refused. So the page waits
// for that answer, then sends the stamp and loads the cards again.
onMounted(async () => {
  if (token === null) return
  if (!tabletop.collection.value) await tabletop.load()
  stamp.value = await sendStamp(token)
  await tabletop.load()
})
</script>

<template>
  <p class="harbor-note" :class="{ 'is-error': tabletop.error.value }" role="status">{{ note }}</p>
  <section class="harbor-panel" aria-live="polite">
    <template v-if="!stamp">
      <h1 class="harbor-title">Harbor Tour</h1>
      <p class="harbor-text">
        At each stop, your guide or the staff hold up a stamp: a QR code that lasts {{ STAMP_MINUTES }} minutes.
        Scan it with this phone's camera to collect the stop's card.
      </p>
    </template>
    <p v-else-if="stamp.busy" class="harbor-text">Checking the stamp.</p>
    <div v-else-if="stamp.ok" class="harbor-stamped">
      <svg class="harbor-seal" viewBox="0 0 100 100" aria-hidden="true">
        <path id="harbor-seal-arc" d="M 21 50 A 29 29 0 1 1 79 50" fill="none" />
        <circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" stroke-width="3" />
        <circle cx="50" cy="50" r="40" fill="none" stroke="currentColor" stroke-width="1.2" />
        <text class="harbor-seal-words"><textPath href="#harbor-seal-arc" startOffset="50%" text-anchor="middle">HARBOR TOUR</textPath></text>
        <text class="harbor-seal-num" x="50" y="66" text-anchor="middle">{{ stamp.stop.number }}</text>
        <text class="harbor-seal-words" x="50" y="81" text-anchor="middle">STOP</text>
      </svg>
      <div>
        <h1 class="harbor-title">Stamped: {{ stamp.stop.title }}</h1>
        <p class="harbor-text">{{ stamp.message }}</p>
      </div>
    </div>
    <div v-else class="harbor-refused">
      <h1 class="harbor-title">No stamp this time</h1>
      <p class="harbor-text">{{ stamp.error }}</p>
    </div>
  </section>
  <Tabletop :tabletop="tabletop" />
</template>

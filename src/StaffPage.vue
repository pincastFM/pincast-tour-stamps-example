<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { loadStaff, requestStamp } from './api.js'

// The staff page: pick the stop, type STAFF_PIN, and hold up the QR code for the group. /staff?stop=<id>
// picks the stop at once, so a partner shop can keep its own address. The PIN stays in this page's memory
// for the next code, and nowhere else.
const info = ref(null)
const stopId = ref(new URLSearchParams(location.search).get('stop') || '')
const pin = ref('')
const busy = ref(false)
const error = ref('')
const stamp = ref(null)
const deadline = ref(0)
const now = ref(Date.now())
let ticker = null

onMounted(async () => {
  info.value = await loadStaff()
  if (!info.value.stops?.some(s => s.id === stopId.value)) stopId.value = ''
  ticker = setInterval(() => { now.value = Date.now() }, 1000)
})
onBeforeUnmount(() => clearInterval(ticker))

const left = computed(() => Math.max(0, Math.ceil((deadline.value - now.value) / 1000)))
const expired = computed(() => stamp.value !== null && left.value === 0)
const clock = computed(() => `${Math.floor(left.value / 60)}:${String(left.value % 60).padStart(2, '0')}`)

async function show() {
  if (busy.value) return
  if (!stopId.value) {
    error.value = 'Pick the stop you are at.'
    return
  }
  busy.value = true
  error.value = ''
  const answer = await requestStamp(pin.value, stopId.value)
  busy.value = false
  if (!answer.ok) {
    error.value = answer.error
    stamp.value = null
    return
  }
  // The countdown runs on this phone's clock from the moment the code arrived, so a phone set to the wrong
  // time still counts the right minutes.
  deadline.value = Date.now() + answer.minutes * 60 * 1000
  now.value = Date.now()
  stamp.value = answer
}

const changeStop = () => { stamp.value = null }
</script>

<template>
  <main class="staff">
    <header class="staff-head">
      <p class="staff-kicker">Harbor Tour</p>
      <h1 class="staff-title">Staff stamp</h1>
    </header>

    <p v-if="info && !info.ok" class="staff-msg is-error" role="alert">{{ info.error }}</p>
    <p v-else-if="info && !info.ready" class="staff-msg is-error" role="alert">{{ info.error }}</p>

    <form v-if="!stamp" class="staff-form" novalidate @submit.prevent="show">
      <label class="staff-field">
        <span>Stop</span>
        <select v-model="stopId">
          <option value="" disabled>Pick the stop you are at</option>
          <option v-for="s in info?.stops || []" :key="s.id" :value="s.id">{{ s.title }}</option>
        </select>
      </label>
      <label class="staff-field">
        <span>Staff PIN</span>
        <input v-model="pin" type="password" autocomplete="current-password" spellcheck="false" enterkeyhint="go">
      </label>
      <button class="staff-btn" type="submit" :disabled="busy || !info?.ready">{{ busy ? 'Making the code' : 'Show the stamp' }}</button>
      <p v-if="error" class="staff-msg is-error" role="alert">{{ error }}</p>
      <p v-if="info?.sample" class="staff-msg is-sample">
        npm run dev takes the sample PIN, <code>sample-staff-pin</code>. npm start refuses it: set STAFF_PIN and STAMP_SECRET first.
      </p>
      <p class="staff-how">
        Visitors scan the code with their phone's camera. A whole group can scan the same code while it lasts,
        {{ info?.minutes ?? 10 }} minutes.
      </p>
    </form>

    <section v-else class="staff-stamp" aria-live="polite">
      <h2 class="staff-stop">{{ stamp.stop.title }}</h2>
      <div class="staff-qr" :class="{ 'is-expired': expired }">
        <svg
          :viewBox="`0 0 ${stamp.qr.size} ${stamp.qr.size}`"
          role="img"
          :aria-label="`QR code for the ${stamp.stop.title} stamp`"
          shape-rendering="crispEdges"
        >
          <rect :width="stamp.qr.size" :height="stamp.qr.size" fill="#fff" />
          <path :d="stamp.qr.path" fill="#000" />
        </svg>
        <p v-if="expired" class="staff-qr-over">This code has run out.</p>
      </div>
      <p class="staff-left">
        <template v-if="expired">Make a new code for the next group.</template>
        <template v-else>Good for <strong>{{ clock }}</strong> more. The whole group can scan it.</template>
      </p>
      <div class="staff-actions">
        <button class="staff-btn" type="button" :disabled="busy" @click="show">New code</button>
        <button class="staff-btn is-quiet" type="button" @click="changeStop">Change stop</button>
      </div>
      <p v-if="error" class="staff-msg is-error" role="alert">{{ error }}</p>
      <p class="staff-link">
        No camera? The same stamp as a link:
        <a :href="stamp.url" target="_blank" rel="noopener">{{ stamp.url }}</a>
      </p>
    </section>
  </main>
</template>

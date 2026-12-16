<script setup lang="ts">
/**
 * The gamma under the theme tiles: darker on the − side, brighter on the +
 * side, sticking at 1 near the middle.
 *
 * Drawn rather than an `<input type="range">`: a native range puts its thumb
 * where the pointer is, so it can't stick at the middle while the pointer
 * moves on. Here the pointer gives the raw position and the thumb is drawn
 * from the value, snapped.
 */
import { computed, ref } from 'vue'
import { GAMMA, gammaOf } from '../themes'

const props = defineProps<{ modelValue: number; labelledby?: string }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: number): void }>()

/** How near the middle, in px, the thumb sticks at 1. */
const SNAP_PX = 6
/** What − and + and the arrow keys move, in stops. */
const NUDGE = 0.25
const KEY_STEP = 0.05

/** Log2 of the gamma, so either side of 1 is as far. */
const stops = computed(() => Math.log2(gammaOf(props.modelValue)))
/** Where the thumb is, 0 to 1. */
const fraction = computed(() => (stops.value + GAMMA.stops) / (2 * GAMMA.stops))

const track = ref<HTMLElement | null>(null)

function set(next: number) {
  const s = Math.min(GAMMA.stops, Math.max(-GAMMA.stops, next))
  const gamma = s === 0 ? GAMMA.base : Math.round(2 ** s * 1000) / 1000
  if (gamma !== props.modelValue) emit('update:modelValue', gamma)
}

/** Moves by `delta` stops, stopping at 1 when it is passed. */
function nudge(delta: number) {
  const from = stops.value
  const to = from + delta
  set(from !== 0 && Math.sign(to) !== Math.sign(from) ? 0 : to)
}

function fromPointer(e: PointerEvent) {
  const rect = track.value?.getBoundingClientRect()
  if (!rect || !rect.width) return
  const x = e.clientX - rect.left
  if (Math.abs(x - rect.width / 2) < SNAP_PX) return set(0)
  const f = Math.min(1, Math.max(0, x / rect.width))
  set((f * 2 - 1) * GAMMA.stops)
}

function down(e: PointerEvent) {
  if (e.button !== 0) return
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  ;(e.currentTarget as HTMLElement).focus()
  fromPointer(e)
}

function move(e: PointerEvent) {
  if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) fromPointer(e)
}

function key(e: KeyboardEvent) {
  const step = { ArrowLeft: -KEY_STEP, ArrowDown: -KEY_STEP, ArrowRight: KEY_STEP, ArrowUp: KEY_STEP }[
    e.key
  ]
  if (step) nudge(step)
  else if (e.key === 'Home') set(-GAMMA.stops)
  else if (e.key === 'End') set(GAMMA.stops)
  else return
  e.preventDefault()
}
</script>

<template>
  <div class="gamma">
    <button
      type="button"
      class="gamma-end minus"
      aria-label="Darker"
      tabindex="-1"
      :disabled="stops <= -GAMMA.stops"
      @click="nudge(-NUDGE)"
    />
    <div
      class="gamma-slider"
      role="slider"
      tabindex="0"
      :aria-labelledby="labelledby"
      :aria-valuemin="+(2 ** -GAMMA.stops).toFixed(2)"
      :aria-valuemax="+(2 ** GAMMA.stops).toFixed(2)"
      :aria-valuenow="modelValue"
      :aria-valuetext="modelValue.toFixed(2)"
      :title="`${modelValue.toFixed(2)} · double-click to reset`"
      @pointerdown="down"
      @pointermove="move"
      @keydown="key"
      @dblclick="set(0)"
    >
      <span ref="track" class="gamma-track">
        <span class="gamma-tick" />
        <span class="gamma-thumb" :style="{ left: `${fraction * 100}%` }" />
      </span>
    </div>
    <button
      type="button"
      class="gamma-end plus"
      aria-label="Brighter"
      tabindex="-1"
      :disabled="stops >= GAMMA.stops"
      @click="nudge(NUDGE)"
    />
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { closeAsk } from '../closing'
import { basename } from '../format'
import { closeTerminal, refocusTerminal } from '../terminal'
import { useEscape } from '../useEscape'

/**
 * Asked by the × and ⌘W when a program runs in the terminal they would
 * close. Closing is the focused choice, as in Terminal.app; the dialog takes
 * the keyboard, so nothing typed meanwhile reaches the terminal behind it.
 */
const confirm = ref<HTMLButtonElement | null>(null)

watch(closeAsk, (ask) => ask && void nextTick(() => confirm.value?.focus()))

function cancel() {
  const path = closeAsk.value?.path
  closeAsk.value = null
  if (path) refocusTerminal(path)
}

function close() {
  const path = closeAsk.value?.path
  closeAsk.value = null
  if (path) closeTerminal(path)
}

useEscape(() => !!closeAsk.value, cancel)
</script>

<template>
  <div v-if="closeAsk" class="scrim" @click.self="cancel">
    <div class="modal" role="alertdialog" aria-labelledby="close-terminal-title">
      <div class="modal-header" data-tauri-drag-region="deep">
        <span id="close-terminal-title">Close the terminal?</span>
      </div>
      <div class="modal-body">
        <p v-if="closeAsk.program">
          <span class="mono">{{ closeAsk.program }}</span> is running in
          {{ basename(closeAsk.path) }}. Closing the terminal ends it.
        </p>
        <p v-else>
          Closing the terminal in {{ basename(closeAsk.path) }} ends whatever
          runs in it.
        </p>
      </div>
      <div class="modal-footer">
        <span class="spacer" />
        <button class="btn" type="button" @click="cancel">Cancel</button>
        <button ref="confirm" class="btn primary danger" type="button" @click="close">
          Close Terminal
        </button>
      </div>
    </div>
  </div>
</template>

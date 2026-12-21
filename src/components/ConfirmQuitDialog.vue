<script setup lang="ts">
import { computed } from 'vue'
import { api } from '../api'
import { currentView } from '../resume'
import DialogScrim from './DialogScrim.vue'

/**
 * Asked on ⌘Q while terminals are running. With a relay holding them, the
 * focused choice keeps them running for the next launch, and ending them
 * takes a click of its own. Without one, quitting can only end them.
 */
const props = defineProps<{ ask: { running: number; waiting: number; persistent: boolean } | null }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const summary = computed(() => {
  const n = props.ask?.running ?? 0
  return n === 1 ? '1 terminal is running.' : `${n} terminals are running.`
})

const waiting = computed(() => {
  const n = props.ask?.waiting ?? 0
  if (!n) return ''
  return n === 1 ? '1 of them is waiting for an answer.' : `${n} of them are waiting for an answer.`
})
</script>

<template>
  <DialogScrim
    v-if="ask"
    role="alertdialog"
    aria-labelledby="quit-title"
    @dismiss="emit('close')"
  >
    <div class="modal">
      <div class="modal-header" data-tauri-drag-region="deep">
        <span id="quit-title">Quit parallelist?</span>
      </div>
      <div class="modal-body">
        <p v-if="ask.persistent">
          {{ summary }} {{ waiting }}
          They can keep running, and come back with their output when
          parallelist opens again.
        </p>
        <p v-else>
          {{ summary }} {{ waiting }}
          Quitting ends every shell and the programs running in them.
        </p>
      </div>
      <div class="modal-footer">
        <span class="spacer" />
        <button class="btn" type="button" @click="emit('close')">Cancel</button>
        <template v-if="ask.persistent">
          <button class="btn danger" type="button" @click="api.quit(true)">
            End all and quit
          </button>
          <button autofocus class="btn primary" type="button" @click="api.quit(false, currentView)">
            Quit, keep terminals
          </button>
        </template>
        <button v-else autofocus class="btn primary danger" type="button" @click="api.quit(true)">
          Quit
        </button>
      </div>
    </div>
  </DialogScrim>
</template>

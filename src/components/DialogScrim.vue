<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

/**
 * Mount with v-if. showModal gives the autofocus control the keyboard,
 * keeps Tab inside the dialog and leaves Enter to the focused control.
 * Escape and a click outside both ask the owner to dismiss the dialog.
 */
const props = defineProps<{ pending?: boolean }>()
const emit = defineEmits<{ dismiss: [] }>()
const dialog = ref<HTMLDialogElement | null>(null)

onMounted(() => {
  const el = dialog.value!
  el.showModal()
  if (props.pending) el.focus()
})
onBeforeUnmount(() => dialog.value?.close())

function onKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing) return
  // WebKit can close a dialog on a second Escape even if its owner refused
  // the first one (unsaved settings). Let the owner decide every time.
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('dismiss')
    return
  }

  // With macOS keyboard navigation off, WebKit skips buttons when tabbing.
  // Keep adjacent actions reachable without changing Tab in the form.
  if (event.key !== 'Tab' || event.metaKey || event.ctrlKey || event.altKey) return
  const target = event.target
  if (!(target instanceof HTMLButtonElement)) return
  const footer = target.closest('.modal-footer, .settings-foot')
  if (!footer) return
  const buttons = [...footer.querySelectorAll<HTMLButtonElement>('button:enabled')]
  const next = buttons[buttons.indexOf(target) + (event.shiftKey ? -1 : 1)]
  if (next) {
    event.preventDefault()
    next.focus()
  }
}

// While the default depends on a check, hold focus on the dialog itself.
// A user who already moved to a control keeps it, as does a dialog above us.
watch(
  () => props.pending,
  (pending) => {
    const el = dialog.value
    if (!pending && el && document.activeElement === el) {
      el.querySelector<HTMLElement>('[autofocus]:enabled')?.focus()
    }
  },
  { flush: 'post' },
)
</script>

<template>
  <dialog
    ref="dialog"
    class="scrim"
    @keydown="onKey"
    @cancel.prevent="emit('dismiss')"
    @click.self="emit('dismiss')"
  >
    <slot />
  </dialog>
</template>

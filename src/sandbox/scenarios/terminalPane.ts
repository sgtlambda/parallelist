import icon from '../../../src-tauri/icons/128x128.png'
import TerminalPane from '../../components/TerminalPane.vue'
import { backend } from '../backend'
import { defineGroup } from '../define'
import { terminals } from '../seed'

const path = '/w/images'

export default defineGroup('TerminalPane', [
  {
    id: 'preview',
    title: 'Pasted image in Codex',
    note: 'The app icon should appear above the prompt. The graphics probe should log typed=false. Press Return to remove the image.',
    component: TerminalPane,
    props: { path },
    layout: 'box',
    size: { width: 540, height: 280 },
    async setup() {
      terminals([{ path, ready: true }])
      const response = await fetch(icon)
      const png = new Uint8Array(await response.arrayBuffer())
      const data = btoa(String.fromCharCode(...png))
      const graphics = (command: string) => '\x1b_G' + command + '\x1b\\'
      let output: (s: string) => void
      backend.handle({
        terminal_open: ({ channel }) => {
          output = (s) => channel.onmessage(new TextEncoder().encode(s).buffer)
          output('\x1b[?1007$p\x1b[c\x1b[6n\x1b[16t' + graphics('a=q,i=1,s=1,v=1,f=24;AAAA'))
          // Codex sends a PNG in chunks of up to 4096 base64 characters.
          output(graphics('a=T,t=d,f=100,c=12,r=6,q=2,i=49408,m=1,C=1;' + data.slice(0, 4096)))
          output(graphics('m=0;' + data.slice(4096)))
          output('\x1b[8;1H› [Image #1] ')
          return { started: false, terminal: { path, projectId: 'app', branch: 'images', kind: 'worktree' } }
        },
        terminal_resize: () => undefined,
        terminal_write: ({ data, typed }) => {
          if (typed && data === '\r') output(graphics('a=d,d=I,i=49408,q=2') + '\r\x1b[K› ')
          return Date.now()
        },
      })
    },
  },
])

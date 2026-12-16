/**
 * The colour themes. Each has a light and a dark palette, and the OS
 * appearance picks between them as it always has: the palettes are written
 * out as a stylesheet, `:root[data-theme=…]` for light and the same inside
 * `prefers-color-scheme: dark`. The first theme is also plain `:root`, so
 * nothing is uncoloured before a theme is chosen.
 *
 * This file is the only place a colour token gets its value. `styles.css`
 * keeps the tokens that aren't colours (sizes, radii).
 *
 * `--ready` is the mark's blue in every theme, apart from the accent: the
 * marks are orange and blue whatever the theme (the onboarding and the site
 * say so), and an accent that turned the ready mark green would make it
 * read as something else.
 */
import { ref } from 'vue'

export type Scheme = 'light' | 'dark'

export interface Palette {
  bg: string
  'bg-raised': string
  /** The window's frame, which the sidebar and the attention queue sit on
   *  and the branch list and detail pane float on as islands: the sidebar's
   *  old colour a step (6%) towards the text, about 1.2:1 against `bg`,
   *  darker than it in a light palette and lighter in a dark one. */
  'bg-sidebar': string
  'bg-hover': string
  'bg-active': string
  border: string
  'border-soft': string
  text: string
  'text-dim': string
  'text-faint': string
  /** Hex: the terminal's selection is derived from it. */
  accent: string
  'accent-fg': string
  /** The ready mark and its queue card. Always a blue. */
  ready: string
  green: string
  red: string
  'danger-bg': string
  'danger-fg': string
  amber: string
  orange: string
  purple: string
  skeleton: string
  'skeleton-hi': string
  /** Behind a label laid over other content: away from the text colour. */
  'label-scrim': string
  /** The chosen segment of a segmented control, raised off its track. */
  'control-on': string
  shadow: string
}

export interface Theme {
  id: string
  name: string
  light: Palette
  dark: Palette
}

/** The status colours most themes share, so each theme states only what
 *  makes it different. */
const STATUS_LIGHT = {
  ready: '#2f6fed',
  green: '#1a7f37',
  red: '#c93c37',
  'danger-bg': '#c93c37',
  'danger-fg': '#ffffff',
  amber: '#9a6700',
  orange: '#d0630e',
  purple: '#7b47c4',
} as const

const STATUS_DARK = {
  ready: '#4b8bff',
  green: '#4ac26b',
  red: '#f2695f',
  'danger-bg': '#c4423a',
  'danger-fg': '#ffffff',
  amber: '#d4a72c',
  orange: '#f0883e',
  purple: '#b585f5',
} as const

/** Hover, borders and skeletons are the text's ink at low strength, tinted
 *  as the theme's neutrals are. */
function ink(rgb: string, scheme: Scheme) {
  const a = (light: number, dark: number) => `rgba(${rgb}, ${scheme === 'light' ? light : dark})`
  return {
    'bg-hover': a(0.045, 0.055),
    'bg-active': a(0.075, 0.09),
    border: a(0.11, 0.12),
    'border-soft': a(0.06, 0.07),
    skeleton: a(0.07, 0.07),
    'skeleton-hi': a(0.13, 0.15),
  }
}

const SHADOW = {
  light: '0 10px 30px rgba(0, 0, 0, 0.16)',
  dark: '0 12px 34px rgba(0, 0, 0, 0.5)',
}

export const THEMES: Theme[] = [
  {
    id: 'graphite',
    name: 'Graphite',
    light: {
      bg: '#f6f6f7',
      'bg-raised': '#ffffff',
      'bg-sidebar': '#e0e0e2',
      ...ink('0, 0, 0', 'light'),
      text: '#1c1c1e',
      'text-dim': '#6d6d72',
      'text-faint': '#96969c',
      accent: '#2f6fed',
      'accent-fg': '#ffffff',
      ...STATUS_LIGHT,
      'label-scrim': 'rgba(255, 255, 255, 0.6)',
      'control-on': '#ffffff',
      shadow: SHADOW.light,
    },
    dark: {
      bg: '#1c1c1e',
      'bg-raised': '#262629',
      'bg-sidebar': '#2d2d2f',
      ...ink('255, 255, 255', 'dark'),
      text: '#f2f2f4',
      'text-dim': '#9e9ea5',
      'text-faint': '#6f6f77',
      accent: '#4b8bff',
      'accent-fg': '#ffffff',
      ...STATUS_DARK,
      'label-scrim': 'rgba(0, 0, 0, 0.2)',
      'control-on': '#4a4a4f',
      shadow: SHADOW.dark,
    },
  },
  {
    id: 'sand',
    name: 'Sand',
    light: {
      bg: '#f4f0e8',
      'bg-raised': '#fffcf6',
      'bg-sidebar': '#ded8cc',
      ...ink('70, 50, 20', 'light'),
      text: '#2a251f',
      'text-dim': '#73695c',
      'text-faint': '#9f9585',
      accent: '#b03d68',
      'accent-fg': '#ffffff',
      ...STATUS_LIGHT,
      green: '#2f7a34',
      red: '#c0392b',
      'danger-bg': '#c0392b',
      amber: '#95650a',
      'label-scrim': 'rgba(255, 252, 246, 0.6)',
      'control-on': '#fffcf6',
      shadow: '0 10px 30px rgba(60, 40, 10, 0.16)',
    },
    dark: {
      bg: '#1f1c18',
      'bg-raised': '#29251f',
      'bg-sidebar': '#2f2b27',
      ...ink('255, 240, 215', 'dark'),
      text: '#f3ede3',
      'text-dim': '#a89e8f',
      'text-faint': '#776e62',
      accent: '#d4588a',
      'accent-fg': '#ffffff',
      ...STATUS_DARK,
      green: '#6cbf5a',
      amber: '#d9a93a',
      'label-scrim': 'rgba(0, 0, 0, 0.2)',
      'control-on': '#4d463d',
      shadow: SHADOW.dark,
    },
  },
  {
    id: 'moss',
    name: 'Moss',
    light: {
      bg: '#f2f5f1',
      'bg-raised': '#fcfdfb',
      'bg-sidebar': '#d9dfd7',
      ...ink('20, 50, 25', 'light'),
      text: '#1d241e',
      'text-dim': '#637066',
      'text-faint': '#8f9a91',
      accent: '#2e7a52',
      'accent-fg': '#ffffff',
      ...STATUS_LIGHT,
      green: '#2a8a3a',
      'label-scrim': 'rgba(252, 253, 251, 0.6)',
      'control-on': '#fcfdfb',
      shadow: SHADOW.light,
    },
    dark: {
      bg: '#171c18',
      'bg-raised': '#1f2620',
      'bg-sidebar': '#272d28',
      ...ink('220, 255, 225', 'dark'),
      text: '#edf3ee',
      'text-dim': '#98a69b',
      'text-faint': '#687569',
      accent: '#3f9a63',
      'accent-fg': '#ffffff',
      ...STATUS_DARK,
      green: '#5cc77a',
      'label-scrim': 'rgba(0, 0, 0, 0.2)',
      'control-on': '#3f4a41',
      shadow: SHADOW.dark,
    },
  },
  {
    id: 'tide',
    name: 'Tide',
    light: {
      bg: '#f1f4f7',
      'bg-raised': '#fbfcfe',
      'bg-sidebar': '#d7dde3',
      ...ink('15, 35, 60', 'light'),
      text: '#18212b',
      'text-dim': '#5e6b78',
      'text-faint': '#8c98a4',
      accent: '#0e7c86',
      'accent-fg': '#ffffff',
      ...STATUS_LIGHT,
      'label-scrim': 'rgba(251, 252, 254, 0.6)',
      'control-on': '#fbfcfe',
      shadow: '0 10px 30px rgba(10, 30, 60, 0.16)',
    },
    dark: {
      bg: '#141a21',
      'bg-raised': '#1c242d',
      'bg-sidebar': '#242b33',
      ...ink('210, 230, 255', 'dark'),
      text: '#edf2f7',
      'text-dim': '#95a2b0',
      'text-faint': '#64707d',
      accent: '#1a96a1',
      'accent-fg': '#ffffff',
      ...STATUS_DARK,
      'label-scrim': 'rgba(0, 0, 0, 0.2)',
      'control-on': '#36424f',
      shadow: SHADOW.dark,
    },
  },
  {
    id: 'plum',
    name: 'Plum',
    light: {
      bg: '#f6f3f8',
      'bg-raised': '#fefcff',
      'bg-sidebar': '#dfd9e4',
      ...ink('45, 20, 65', 'light'),
      text: '#241c2b',
      'text-dim': '#6c6276',
      'text-faint': '#998fa3',
      accent: '#7445c7',
      'accent-fg': '#ffffff',
      ...STATUS_LIGHT,
      // Apart from the accent, which has taken the violet.
      purple: '#a03fb0',
      'label-scrim': 'rgba(254, 252, 255, 0.6)',
      'control-on': '#fefcff',
      shadow: '0 10px 30px rgba(40, 10, 60, 0.16)',
    },
    dark: {
      bg: '#1c1820',
      'bg-raised': '#25202b',
      'bg-sidebar': '#2d2832',
      ...ink('240, 220, 255', 'dark'),
      text: '#f3eff7',
      'text-dim': '#a59cae',
      'text-faint': '#746b7d',
      accent: '#8f63e0',
      'accent-fg': '#ffffff',
      ...STATUS_DARK,
      purple: '#d77ee6',
      'label-scrim': 'rgba(0, 0, 0, 0.2)',
      'control-on': '#4a4152',
      shadow: SHADOW.dark,
    },
  },
  {
    id: 'slate',
    name: 'Slate',
    light: {
      bg: '#f3f4f7',
      'bg-raised': '#fdfdff',
      'bg-sidebar': '#dddee2',
      ...ink('20, 25, 60', 'light'),
      text: '#1b1e27',
      'text-dim': '#626777',
      'text-faint': '#8f94a2',
      accent: '#4d55c8',
      'accent-fg': '#ffffff',
      ...STATUS_LIGHT,
      'label-scrim': 'rgba(253, 253, 255, 0.6)',
      'control-on': '#fdfdff',
      shadow: '0 10px 30px rgba(15, 20, 50, 0.16)',
    },
    dark: {
      bg: '#17191f',
      'bg-raised': '#1f222a',
      'bg-sidebar': '#282a30',
      ...ink('215, 220, 255', 'dark'),
      text: '#eef0f6',
      'text-dim': '#9a9fb0',
      'text-faint': '#6b7081',
      accent: '#737cf0',
      'accent-fg': '#ffffff',
      ...STATUS_DARK,
      'label-scrim': 'rgba(0, 0, 0, 0.2)',
      'control-on': '#3c4050',
      shadow: SHADOW.dark,
    },
  },
  {
    // No hue at all: the accent is the text's own black or white, so the
    // marks and statuses are the only colour in the window.
    id: 'ink',
    name: 'Ink',
    light: {
      bg: '#f7f7f7',
      'bg-raised': '#ffffff',
      'bg-sidebar': '#e1e1e1',
      ...ink('0, 0, 0', 'light'),
      text: '#111111',
      'text-dim': '#666666',
      'text-faint': '#959595',
      accent: '#1f1f1f',
      'accent-fg': '#ffffff',
      ...STATUS_LIGHT,
      'label-scrim': 'rgba(255, 255, 255, 0.6)',
      'control-on': '#ffffff',
      shadow: SHADOW.light,
    },
    dark: {
      bg: '#131313',
      'bg-raised': '#1b1b1b',
      'bg-sidebar': '#262626',
      ...ink('255, 255, 255', 'dark'),
      text: '#f4f4f4',
      'text-dim': '#a0a0a0',
      'text-faint': '#6e6e6e',
      accent: '#e8e8e8',
      'accent-fg': '#131313',
      ...STATUS_DARK,
      'label-scrim': 'rgba(0, 0, 0, 0.2)',
      'control-on': '#3a3a3a',
      shadow: SHADOW.dark,
    },
  },
  {
    id: 'cocoa',
    name: 'Cocoa',
    light: {
      bg: '#f5f1ee',
      'bg-raised': '#fffcfa',
      'bg-sidebar': '#e0dbd8',
      ...ink('60, 35, 20', 'light'),
      text: '#2b211c',
      'text-dim': '#76675e',
      'text-faint': '#a1928a',
      accent: '#3f6aa3',
      'accent-fg': '#ffffff',
      ...STATUS_LIGHT,
      'label-scrim': 'rgba(255, 252, 250, 0.6)',
      'control-on': '#fffcfa',
      shadow: '0 10px 30px rgba(50, 30, 15, 0.16)',
    },
    dark: {
      bg: '#1d1714',
      'bg-raised': '#271f1b',
      'bg-sidebar': '#2e2825',
      ...ink('255, 235, 220', 'dark'),
      text: '#f4ece7',
      'text-dim': '#ab9c93',
      'text-faint': '#7a6c64',
      accent: '#5f8bc8',
      'accent-fg': '#ffffff',
      ...STATUS_DARK,
      'label-scrim': 'rgba(0, 0, 0, 0.2)',
      'control-on': '#4a3f39',
      shadow: SHADOW.dark,
    },
  },
  {
    id: 'olive',
    name: 'Olive',
    light: {
      bg: '#f4f4ec',
      'bg-raised': '#fdfdf7',
      'bg-sidebar': '#deded6',
      ...ink('40, 45, 10', 'light'),
      text: '#22241a',
      'text-dim': '#6a6c58',
      'text-faint': '#979983',
      accent: '#5c6b1c',
      'accent-fg': '#ffffff',
      ...STATUS_LIGHT,
      'label-scrim': 'rgba(253, 253, 247, 0.6)',
      'control-on': '#fdfdf7',
      shadow: SHADOW.light,
    },
    dark: {
      bg: '#1a1b14',
      'bg-raised': '#22241b',
      'bg-sidebar': '#2b2c24',
      ...ink('245, 250, 220', 'dark'),
      text: '#f0f1e6',
      'text-dim': '#a3a58f',
      'text-faint': '#72745f',
      // Light enough that the text on it is dark, as in Ink.
      accent: '#8f9e3c',
      'accent-fg': '#16170f',
      ...STATUS_DARK,
      'label-scrim': 'rgba(0, 0, 0, 0.2)',
      'control-on': '#43453a',
      shadow: SHADOW.dark,
    },
  },
  {
    id: 'rose',
    name: 'Rose',
    light: {
      bg: '#f8f2f4',
      'bg-raised': '#fffbfc',
      'bg-sidebar': '#e3dcde',
      ...ink('65, 20, 35', 'light'),
      text: '#2b1d22',
      'text-dim': '#77626a',
      'text-faint': '#a38f97',
      accent: '#a6307e',
      'accent-fg': '#ffffff',
      ...STATUS_LIGHT,
      'label-scrim': 'rgba(255, 251, 252, 0.6)',
      'control-on': '#fffbfc',
      shadow: '0 10px 30px rgba(60, 15, 30, 0.16)',
    },
    dark: {
      bg: '#1f171a',
      'bg-raised': '#291f23',
      'bg-sidebar': '#30282b',
      ...ink('255, 225, 235', 'dark'),
      text: '#f7edf1',
      'text-dim': '#ad9aa2',
      'text-faint': '#7c6a71',
      accent: '#d65aa8',
      'accent-fg': '#ffffff',
      ...STATUS_DARK,
      'label-scrim': 'rgba(0, 0, 0, 0.2)',
      'control-on': '#4c3d43',
      shadow: SHADOW.dark,
    },
  },
]

export const DEFAULT_THEME = THEMES[0].id

export function themeById(id: string | null | undefined): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0]
}

/** The gamma Settings offers, applied on top of every theme: above 1
 *  lifts its colours, below 1 darkens them. Black and white stay as they
 *  are, so a dark palette moves the most where a light one barely does at
 *  the top. `stops` is the range either side of 1 in log2, so darker and
 *  brighter are the same distance on the slider: about 0.59 to 1.68. */
export const GAMMA = { base: 1, stops: 0.75 } as const

/** A gamma from the config, which may predate it or hold anything. */
export function gammaOf(value: unknown): number {
  const g = typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : GAMMA.base
  return Math.min(2 ** GAMMA.stops, Math.max(2 ** -GAMMA.stops, g))
}

const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, '0')

/** One sRGB channel, 0–255, through the gamma curve. */
function channel(c: number, gamma: number): number {
  return 255 * Math.pow(Math.min(255, Math.max(0, c)) / 255, 1 / gamma)
}

/** Every colour in a token's value through the gamma curve: `#rrggbb`, and
 *  the channels of `rgb()` / `rgba()` (their alpha kept), so the shadows and
 *  the inks change with the rest. */
export function adjustColor(value: string, gamma: number): string {
  if (gamma === GAMMA.base) return value
  return value
    .replace(/#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})\b/gi, (_, r, g, b) =>
      '#' + [r, g, b].map((h: string) => hex2(channel(parseInt(h, 16), gamma))).join(''),
    )
    .replace(/rgba?\(([^)]*)\)/g, (whole, args: string) => {
      const parts = args.split(',').map((p) => p.trim())
      if (parts.length < 3) return whole
      const rgb = parts.slice(0, 3).map((p) => Math.round(channel(Number(p), gamma)))
      const alpha = parts[3]
      return alpha === undefined ? `rgb(${rgb.join(', ')})` : `rgba(${rgb.join(', ')}, ${alpha})`
    })
}

/** A palette through the gamma curve. */
export function withGamma(palette: Palette, gamma: number): Palette {
  if (gamma === GAMMA.base) return palette
  return Object.fromEntries(
    Object.entries(palette).map(([name, value]) => [name, adjustColor(value, gamma)]),
  ) as unknown as Palette
}

function declarations(palette: Palette, scheme: Scheme, gamma: number): string {
  const lines = Object.entries(withGamma(palette, gamma)).map(([name, value]) => `  --${name}: ${value};`)
  return `${lines.join('\n')}\n  color-scheme: ${scheme};`
}

/** Every theme as CSS, through the gamma curve. A selector of
 *  `:root[data-theme]` outranks the plain `:root`, and each theme's dark rule
 *  comes after its light one, so the shown theme's palette for the OS
 *  appearance is the one that applies. */
export function themeCss(gamma: number = GAMMA.base): string {
  const rules: string[] = []
  const selector = (t: Theme) =>
    t.id === DEFAULT_THEME ? `:root, :root[data-theme='${t.id}']` : `:root[data-theme='${t.id}']`
  for (const t of THEMES) rules.push(`${selector(t)} {\n${declarations(t.light, 'light', gamma)}\n}`)
  const dark = THEMES.map((t) => `${selector(t)} {\n${declarations(t.dark, 'dark', gamma)}\n}`)
  rules.push(`@media (prefers-color-scheme: dark) {\n${dark.join('\n')}\n}`)
  return rules.join('\n')
}

const STORAGE_KEY = 'parallelist:theme'
const GAMMA_KEY = 'parallelist:theme-gamma'

/** The theme on screen: the saved one, or the one Settings is previewing. */
export const shownTheme = ref<string>(DEFAULT_THEME)
/** The gamma on screen, as `shownTheme`. */
export const shownGamma = ref<number>(GAMMA.base)

let sheet: HTMLStyleElement | null = null
/** The gamma the stylesheet is written for, and a frame to write a newer
 *  one: a slider being dragged asks many times a frame, and each write
 *  restyles the window and the terminals. */
let written: number = GAMMA.base
let frame = 0

function writeGamma(gamma: number) {
  if (sheet && gamma !== written) sheet.textContent = themeCss(gamma)
  written = gamma
  // After the stylesheet, so whatever watches it reads the new colours.
  shownGamma.value = gamma
}

export function showTheme(id: string | null | undefined, gamma?: unknown) {
  const theme = themeById(id)
  const g = gammaOf(gamma)
  document.documentElement.dataset.theme = theme.id
  shownTheme.value = theme.id
  cancelAnimationFrame(frame)
  if (g !== written) frame = requestAnimationFrame(() => writeGamma(g))
  else shownGamma.value = g
  try {
    localStorage.setItem(STORAGE_KEY, theme.id)
    localStorage.setItem(GAMMA_KEY, String(g))
  } catch {
    /* no storage: the config still has it, a moment later */
  }
}

/** Writes the themes' stylesheet, and shows the theme last shown, before the
 *  config has loaded, so the window doesn't open in the default and then
 *  change colour. */
export function installThemes() {
  let last: string | null = null
  let gamma: number = GAMMA.base
  try {
    last = localStorage.getItem(STORAGE_KEY)
    const stored = localStorage.getItem(GAMMA_KEY)
    if (stored !== null) gamma = gammaOf(Number(stored))
  } catch {
    /* as above */
  }
  sheet = document.createElement('style')
  sheet.id = 'themes'
  sheet.textContent = themeCss(gamma)
  document.head.prepend(sheet)
  written = gamma
  shownGamma.value = gamma
  showTheme(last, gamma)
}

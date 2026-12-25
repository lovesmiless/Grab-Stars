import { readonly, ref } from 'vue'

const dark = ref(false)
let initialized = false

function applyTheme(value) {
  dark.value = value
  if (typeof document === 'undefined') return
  document.documentElement.classList.toggle('dark', value)
  document.documentElement.style.colorScheme = value ? 'dark' : 'light'
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', value ? '#070e0d' : '#f5f6f0')
}

export function useTheme() {
  if (!initialized && typeof document !== 'undefined') {
    initialized = true
    dark.value = document.documentElement.classList.contains('dark')
  }

  function setTheme(value) {
    applyTheme(Boolean(value))
    try {
      window.localStorage.setItem('grabstars:theme', dark.value ? 'dark' : 'light')
    } catch {
      /* Theme preference is optional. */
    }
  }

  function toggleTheme() {
    setTheme(!dark.value)
  }

  return {
    isDark: readonly(dark),
    setTheme,
    toggleTheme,
  }
}

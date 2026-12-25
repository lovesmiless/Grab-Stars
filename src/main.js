import { createApp } from 'vue'
import '@fontsource-variable/manrope'
import '@fontsource-variable/jetbrains-mono'
import './style.css'
import App from './App.vue'
import { useTheme } from './composables/useTheme'

useTheme()
createApp(App).mount('#app')

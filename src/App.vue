<script setup>
import { computed, ref, watch } from 'vue'
import AppFooter from './components/AppFooter.vue'
import AppHeader from './components/AppHeader.vue'
import DashboardView from './components/DashboardView.vue'
import SettingsView from './components/SettingsView.vue'

const activeTab = ref('dashboard')
const currentView = computed(() => (activeTab.value === 'dashboard' ? DashboardView : SettingsView))

watch(activeTab, () => {
  window.scrollTo({ top: 0, behavior: 'auto' })
})

function openSettings() {
  activeTab.value = 'settings'
}
</script>

<template>
  <div class="flex min-h-screen flex-col">
    <AppHeader v-model:active-tab="activeTab" />
    <div class="flex-1">
      <KeepAlive>
        <component :is="currentView" @open-settings="openSettings" />
      </KeepAlive>
    </div>
    <AppFooter />
  </div>
</template>

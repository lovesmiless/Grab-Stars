<script setup>
import { LayoutDashboard, Moon, SlidersHorizontal, Sun } from '@lucide/vue'
import { useTheme } from '../composables/useTheme'
import BrandMark from './BrandMark.vue'

defineProps({
  activeTab: {
    type: String,
    required: true,
  },
})

const emit = defineEmits(['update:activeTab'])
const { isDark, toggleTheme } = useTheme()

const tabs = [
  { id: 'dashboard', label: '总览', icon: LayoutDashboard },
  { id: 'settings', label: '抓取设置', icon: SlidersHorizontal },
]
</script>

<template>
  <header class="sticky top-0 z-40 border-b border-line/70 bg-bg/80 backdrop-blur-xl">
    <div class="dashboard-container flex h-16 items-center justify-between gap-2">
      <button
        type="button"
        class="flex min-w-0 shrink-0 items-center gap-2.5 rounded-xl text-left"
        aria-label="Grab Stars 总览"
        @click="emit('update:activeTab', 'dashboard')"
      >
        <span class="h-9 w-9 shrink-0 overflow-hidden rounded-xl shadow-sm">
          <BrandMark />
        </span>
        <span class="min-w-0 leading-none">
          <span class="block whitespace-nowrap font-display text-[16px] font-extrabold tracking-[-0.04em] text-ink sm:text-[17px]">
            Grab Stars
          </span>
          <span class="eyebrow mt-1 hidden text-[8px] text-muted md:block">Open source radar</span>
        </span>
      </button>

      <nav
        class="flex items-center rounded-full border border-line bg-surface/85 p-1 shadow-sm"
        aria-label="主导航"
      >
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-bold transition sm:px-4"
          :class="activeTab === tab.id
            ? 'bg-ink text-surface shadow-sm dark:bg-accent dark:text-accent-ink'
            : 'text-muted hover:text-ink'"
          :aria-current="activeTab === tab.id ? 'page' : undefined"
          :data-testid="`nav-${tab.id}`"
          @click="emit('update:activeTab', tab.id)"
        >
          <component :is="tab.icon" :size="15" :stroke-width="2.2" class="hidden sm:block" aria-hidden="true" />
          {{ tab.label }}
        </button>
      </nav>

      <div class="flex shrink-0 items-center gap-2">
        <span class="hidden items-center gap-2 text-[11px] font-semibold text-muted lg:inline-flex">
          <span class="relative flex h-2 w-2">
            <span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal opacity-50" />
            <span class="relative inline-flex h-2 w-2 rounded-full bg-teal" />
          </span>
          每 4 小时同步
        </span>
        <button
          type="button"
          class="icon-button h-9 w-9 sm:h-10 sm:w-10"
          :aria-label="isDark ? '切换到浅色模式' : '切换到深色模式'"
          :title="isDark ? '切换到浅色模式' : '切换到深色模式'"
          data-testid="theme-toggle"
          @click="toggleTheme"
        >
          <Sun v-if="isDark" :size="17" :stroke-width="2.1" aria-hidden="true" />
          <Moon v-else :size="17" :stroke-width="2.1" aria-hidden="true" />
        </button>
      </div>
    </div>
  </header>
</template>

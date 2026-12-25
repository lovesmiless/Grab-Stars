<script setup>
import { Orbit } from '@lucide/vue'
</script>

<template>
  <footer class="mt-14 border-t border-line/80 pb-8 pt-6">
    <div class="dashboard-container flex flex-col gap-3 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
      <div class="flex items-center gap-2.5">
        <span class="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-ink text-accent dark:bg-accent dark:text-accent-ink">
          <Orbit :size="15" :stroke-width="2.2" aria-hidden="true" />
        </span>
        <span><strong class="font-bold text-ink">Grab Stars</strong> · 用数据看见开源世界正在上升的星。</span>
      </div>
      <p class="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted/85">
        Static site · GitHub REST API · 4h cron · no backend
      </p>
    </div>
  </footer>
</template>

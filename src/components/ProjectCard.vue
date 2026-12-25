<script setup>
import { computed } from 'vue'
import { ArrowUpRight, GitFork, Star, TrendingUp } from '@lucide/vue'
import { categoryMeta } from '../lib/categories'
import {
  PERIOD_INFO,
  formatCompact,
  formatNumber,
  languageColor,
  normalizePeriod,
  repoAccent,
  repoInitial,
  splitRepoName,
} from '../lib/format'

const props = defineProps({
  project: {
    type: Object,
    required: true,
  },
  rank: {
    type: Number,
    default: 0,
  },
  period: {
    type: String,
    default: 'day',
  },
})

const names = computed(() => splitRepoName(props.project.name))
const category = computed(() => categoryMeta(props.project.category))
const periodInfo = computed(() => PERIOD_INFO[normalizePeriod(props.period)])
const tags = computed(() => (Array.isArray(props.project.tags) ? props.project.tags.slice(0, 3) : []))
const repoUrl = computed(() => (
  /^https?:\/\//i.test(String(props.project.url || '')) ? props.project.url : '#'
))
const description = computed(() => String(props.project.description || '').trim())
const language = computed(() => String(props.project.language || 'Unknown'))
</script>

<template>
  <article
    class="group relative rounded-2xl border border-line/85 bg-surface p-4 transition duration-300 hover:-translate-y-0.5 hover:border-ink/20 hover:shadow-lift sm:p-5 lg:flex lg:items-center lg:gap-5"
    data-testid="project-card"
  >
    <div class="flex min-w-0 flex-1 items-start gap-3 sm:gap-4">
      <span
        v-if="rank"
        class="hidden w-7 shrink-0 pt-3 text-right font-mono text-[10.5px] font-medium text-muted/60 lg:block"
        aria-hidden="true"
      >
        {{ String(rank).padStart(2, '0') }}
      </span>
      <div
        class="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl font-display text-base font-extrabold shadow-sm ring-1 ring-black/5 sm:h-12 sm:w-12"
        :style="repoAccent(project.name)"
        aria-hidden="true"
      >
        {{ repoInitial(project.name) }}
      </div>

      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <a
            :href="repoUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="group/link inline-flex min-w-0 items-baseline break-all font-display text-[15px] font-extrabold leading-6 tracking-[-0.025em] text-ink decoration-teal/60 decoration-2 underline-offset-4 hover:underline sm:text-base"
            :aria-label="`打开 ${project.name} 的 GitHub 仓库（新窗口）`"
          >
            <span v-if="names.owner" class="font-semibold text-muted">{{ names.owner }}/</span>
            <span>{{ names.repo }}</span>
            <ArrowUpRight
              :size="14"
              :stroke-width="2.3"
              class="ml-0.5 inline shrink-0 text-muted transition duration-200 group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5 group-hover/link:text-teal"
              aria-hidden="true"
            />
          </a>
          <span
            v-if="project.archived"
            class="rounded-md border border-warn/25 bg-warn/10 px-1.5 py-0.5 text-[10px] font-bold text-warn"
          >
            已归档
          </span>
          <span
            v-if="project.is_fork"
            class="rounded-md border border-line bg-raised px-1.5 py-0.5 text-[10px] font-bold text-muted"
          >
            Fork
          </span>
        </div>

        <p
          class="mt-1.5 line-clamp-2 text-[13px] leading-6 text-muted sm:text-[13.5px]"
          :title="description"
        >
          {{ description || '这个项目暂时没有填写简介。' }}
        </p>

        <div class="mt-3 flex flex-wrap items-center gap-1.5">
          <span class="category-pill" :style="{ '--cat': category.color }">
            <span class="category-dot" aria-hidden="true" />
            {{ category.label }}
          </span>
          <span class="inline-flex items-center gap-1.5 rounded-full border border-line/80 bg-raised px-2.5 py-1 text-[11px] font-semibold leading-none text-muted">
            <span
              class="h-2 w-2 shrink-0 rounded-full"
              :style="{ backgroundColor: languageColor(language) }"
              aria-hidden="true"
            />
            {{ language }}
          </span>
          <span v-for="tag in tags" :key="tag" class="tag-pill">#{{ tag }}</span>
        </div>
      </div>
    </div>

    <div
      class="mt-4 grid shrink-0 grid-cols-3 gap-4 border-t border-line/70 pt-3 lg:mt-0 lg:w-[250px] lg:gap-5 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0"
    >
      <div class="min-w-0">
        <div class="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
          <Star :size="11" :stroke-width="2.2" aria-hidden="true" />
          Stars
        </div>
        <div
          class="mt-1 font-mono text-[15px] font-semibold leading-none text-ink"
          :title="formatNumber(project.stars)"
        >
          {{ formatCompact(project.stars) }}
        </div>
      </div>
      <div class="min-w-0">
        <div class="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.04em] text-muted">
          <TrendingUp :size="11" :stroke-width="2.2" class="text-accent-text" aria-hidden="true" />
          {{ periodInfo.short }}新增
        </div>
        <div
          class="mt-1 font-mono text-[15px] font-semibold leading-none text-accent-text"
          :title="`${periodInfo.window}新增 ${formatNumber(project.today_stars)}`"
        >
          +{{ formatCompact(project.today_stars) }}
        </div>
      </div>
      <div class="min-w-0">
        <div class="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
          <GitFork :size="11" :stroke-width="2.2" aria-hidden="true" />
          Forks
        </div>
        <div
          class="mt-1 font-mono text-[15px] font-semibold leading-none text-ink"
          :title="formatNumber(project.forks)"
        >
          {{ formatCompact(project.forks) }}
        </div>
      </div>
    </div>
  </article>
</template>

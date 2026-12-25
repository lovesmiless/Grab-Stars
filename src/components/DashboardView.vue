<script setup>
import { computed, reactive, ref, watch } from 'vue'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  Code2,
  Database,
  Layers3,
  ListFilter,
  Radar,
  RefreshCw,
  RotateCcw,
  Search,
  SearchX,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  WifiOff,
  X,
} from '@lucide/vue'
import { useDataset } from '../composables/useDataset'
import { CATEGORY_LABELS } from '../lib/categories'
import {
  PERIOD_INFO,
  formatCompact,
  formatDateLong,
  formatDateShort,
  formatDateTime,
  formatNumber,
  formatPercent,
  languageColor,
  normalizePeriod,
  relativeTime,
} from '../lib/format'
import {
  categoryOptions,
  filterAndSortProjects,
  languageOptions,
  sumMetric,
  topLanguage,
} from '../lib/projects'
import DonutChart from './DonutChart.vue'
import GrowthChart from './GrowthChart.vue'
import OrbitArt from './OrbitArt.vue'
import ProjectCard from './ProjectCard.vue'

const emit = defineEmits(['open-settings'])

const {
  manifest,
  selectedDate,
  pendingDate,
  allDates,
  months,
  previousDate,
  nextDate,
  selectedProjects: projects,
  dateGroups,
  period,
  rankBy,
  hasData,
  loading,
  monthLoading,
  error,
  monthError,
  failedDate,
  initialize,
  selectDate,
  retryFailedMonth,
  clearMonthError,
} = useDataset()

const filters = reactive({
  query: '',
  language: 'all',
  category: 'all',
  sort: 'stars',
})
const chartDimension = ref('language')
const visibleCount = ref(8)

const periodInfo = computed(() => PERIOD_INFO[normalizePeriod(period.value)])
const displayDate = computed(() => pendingDate.value || selectedDate.value)
const hasDateData = computed(() => Boolean(selectedDate.value))

watch(selectedDate, () => {
  filters.language = 'all'
  filters.category = 'all'
  filters.query = ''
  filters.sort = 'stars'
  visibleCount.value = 8
})

watch(
  [() => filters.query, () => filters.language, () => filters.category, () => filters.sort],
  () => {
    visibleCount.value = 8
  },
)

const topLanguageInfo = computed(() => topLanguage(projects.value))
const languageCount = computed(() => new Set(projects.value.map((project) => project.language || 'Unknown')).size)
const categoryCount = computed(() => new Set(projects.value.map((project) => project.category).filter(Boolean)).size)

const statCards = computed(() => {
  const list = projects.value
  const growth = sumMetric(list, 'today_stars')
  const top = topLanguageInfo.value
  return [
    {
      key: 'count',
      label: '当日收录',
      value: formatNumber(list.length),
      unit: '个项目',
      hint: `${languageCount.value} 种语言 · ${categoryCount.value} 个领域`,
      icon: Layers3,
      iconClass: 'bg-teal/10 text-teal',
    },
    {
      key: 'growth',
      label: `${periodInfo.value.label} Star`,
      value: `+${formatCompact(growth)}`,
      unit: '',
      hint: `${periodInfo.value.window} · ${periodInfo.value.trend}口径${manifest.value?.demo ? ' · 演示增量' : ''}`,
      icon: TrendingUp,
      iconClass: 'bg-accent/25 text-accent-text',
    },
    {
      key: 'language',
      label: '最热语言',
      value: top?.label || '—',
      unit: '',
      hint: top
        ? `${top.count} 个项目 · 占比 ${formatPercent((top.count / Math.max(list.length, 1)) * 100)}`
        : '当日暂无语言统计',
      icon: Code2,
      iconClass: 'bg-ink/[0.055] text-ink',
      compact: true,
      swatch: top ? languageColor(top.label) : null,
    },
    {
      key: 'updated',
      label: '最后更新',
      value: relativeTime(manifest.value?.updated_at),
      unit: '',
      hint: `${formatDateTime(manifest.value?.updated_at)} · 本地时间`,
      icon: Clock3,
      iconClass: 'bg-ink/[0.055] text-ink',
      compact: true,
    },
  ]
})

const languageChoices = computed(() => languageOptions(projects.value))
const categoryChoices = computed(() => categoryOptions(projects.value))
const sortChoices = computed(() => [
  { value: 'stars', label: 'Stars 总数' },
  { value: 'today_stars', label: `${periodInfo.value.short}新增` },
  { value: 'forks', label: 'Fork 数' },
])

const filteredProjects = computed(() => filterAndSortProjects(projects.value, {
  query: filters.query,
  language: filters.language,
  category: filters.category,
  sort: filters.sort,
  categoryLabels: CATEGORY_LABELS,
}))
const visibleProjects = computed(() => filteredProjects.value.slice(0, visibleCount.value))
const remainingCount = computed(() => Math.max(0, filteredProjects.value.length - visibleProjects.value.length))
const hasActiveFilters = computed(() => (
  Boolean(filters.query.trim()) || filters.language !== 'all' || filters.category !== 'all' || filters.sort !== 'stars'
))

const donutTitle = computed(() => (
  chartDimension.value === 'category' ? '功能领域分布' : '编程语言分布'
))
const donutDescription = computed(() => (
  chartDimension.value === 'category' ? '当日收录按功能领域拆分' : '当日收录按编程语言拆分'
))
function goToDate(date) {
  if (date) selectDate(date)
}

function onDateChange(event) {
  goToDate(event.target.value)
}

function resetFilters() {
  filters.query = ''
  filters.language = 'all'
  filters.category = 'all'
  filters.sort = 'stars'
}
</script>

<template>
  <main class="dashboard-container pb-2">
    <div
      v-if="monthLoading"
      class="fixed inset-x-0 top-16 z-50 h-0.5 overflow-hidden bg-teal/15"
      role="progressbar"
      aria-label="正在加载所选月份的数据"
    >
      <div class="h-full w-full origin-left animate-pulse bg-teal" />
    </div>

    <!-- Hero / snapshot navigator -->
    <section class="relative mt-5 overflow-hidden rounded-[2rem] border border-line bg-surface/55 sm:mt-7">
      <div class="tech-grid pointer-events-none absolute inset-0 opacity-70" aria-hidden="true" />
      <div
        class="pointer-events-none absolute -right-16 top-1/2 hidden h-[540px] w-[540px] -translate-y-1/2 opacity-80 lg:block"
        aria-hidden="true"
      >
        <OrbitArt />
      </div>

      <div class="relative grid gap-7 p-5 sm:p-8 lg:grid-cols-[minmax(0,1.18fr)_minmax(330px,0.82fr)] lg:items-center lg:gap-8 lg:p-10 xl:p-12">
        <div class="min-w-0 max-w-[660px]">
          <div class="flex flex-wrap items-center gap-2">
            <span class="eyebrow inline-flex items-center gap-2">
              <span class="h-1.5 w-1.5 rounded-full bg-teal" aria-hidden="true" />
              Open source pulse
            </span>
            <span
              v-if="manifest?.demo"
              class="rounded-full border border-warn/25 bg-warn/10 px-2.5 py-1 text-[10px] font-bold leading-none text-warn"
              title="仓库内置了演示数据；清除后运行一次真实抓取即可切换为正式数据。"
            >
              演示数据
            </span>
            <span
              v-if="rankBy === 'trending_stars'"
              class="rounded-full border border-teal/25 bg-teal/10 px-2.5 py-1 text-[10px] font-bold leading-none text-teal"
            >
              按{{ periodInfo.trend }}新增排序
            </span>
          </div>

          <h1 class="display-title mt-5 text-balance text-[36px] sm:text-[48px] xl:text-[60px]">
            看见开源世界里，<br />
            <span class="relative inline-block">
              正在上升的<span class="relative z-0">
                星。
                <span
                  class="absolute inset-x-[-0.04em] bottom-[0.03em] -z-10 h-[0.25em] -rotate-1 rounded-sm bg-accent/80"
                  aria-hidden="true"
                />
              </span>
            </span>
          </h1>

          <p class="mt-5 max-w-[540px] text-pretty text-sm leading-7 text-muted sm:text-[15px]">
            每 4 小时记录一次 GitHub 热门项目。用趋势图表、语言与领域筛选，从噪声里找到下一个值得关注的开源项目。
          </p>

          <div class="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2.5 text-[11.5px] font-semibold text-muted">
            <span class="inline-flex items-center gap-1.5">
              <ShieldCheck :size="14" :stroke-width="2.1" class="text-teal" aria-hidden="true" />
              纯静态，无自建后端
            </span>
            <span class="inline-flex items-center gap-1.5">
              <Database :size="14" :stroke-width="2.1" class="text-teal" aria-hidden="true" />
              按月懒加载
            </span>
            <span class="inline-flex items-center gap-1.5">
              <TrendingUp :size="14" :stroke-width="2.1" class="text-teal" aria-hidden="true" />
              可追溯的增量快照
            </span>
          </div>
        </div>

        <!-- Snapshot control card -->
        <div class="relative">
          <div
            class="relative z-10 rounded-3xl border border-line bg-surface/92 p-5 shadow-lift backdrop-blur-xl sm:p-6"
            :aria-busy="monthLoading || loading"
          >
            <div class="flex items-center justify-between gap-3">
              <span class="eyebrow">Data snapshot</span>
              <span class="inline-flex items-center gap-1.5 rounded-full border border-line bg-raised px-2.5 py-1 font-mono text-[10px] font-medium text-muted">
                <span class="h-1.5 w-1.5 rounded-full bg-teal" aria-hidden="true" />
                {{ periodInfo.trend }}口径
              </span>
            </div>

            <template v-if="loading">
              <div class="mt-5 space-y-3" aria-hidden="true">
                <div class="skeleton h-10 w-40" />
                <div class="skeleton h-4 w-52" />
                <div class="skeleton mt-5 h-11 w-full rounded-xl" />
              </div>
              <p class="mt-4 text-xs text-muted">正在加载最新快照…</p>
            </template>

            <template v-else>
              <div class="mt-4 flex items-end justify-between gap-3">
                <div class="min-w-0">
                  <p class="font-display text-[34px] font-extrabold leading-none tracking-[-0.055em] text-ink">
                    {{ displayDate ? formatDateShort(displayDate) : '--.--' }}
                  </p>
                  <p class="mt-2 text-xs font-semibold text-muted">
                    {{ formatDateLong(selectedDate) }}
                  </p>
                </div>
                <div class="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    class="icon-button-sm"
                    :disabled="!previousDate || monthLoading"
                    aria-label="切换到前一个有数据的日期"
                    title="前一个有数据的日期"
                    data-testid="prev-date"
                    @click="goToDate(previousDate)"
                  >
                    <ChevronLeft :size="16" :stroke-width="2.3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="icon-button-sm"
                    :disabled="!nextDate || monthLoading"
                    aria-label="切换到后一个有数据的日期"
                    title="后一个有数据的日期"
                    data-testid="next-date"
                    @click="goToDate(nextDate)"
                  >
                    <ChevronRight :size="16" :stroke-width="2.3" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <label for="snapshot-date" class="field-label mt-5">跳转到有数据的日期</label>
              <div class="relative">
                <select
                  id="snapshot-date"
                  class="select font-mono text-xs"
                  :value="pendingDate || selectedDate"
                  :disabled="monthLoading || !allDates.length"
                  data-testid="date-select"
                  @change="onDateChange"
                >
                  <optgroup v-for="group in dateGroups" :key="group.month" :label="group.label">
                    <option v-for="date in group.dates" :key="date" :value="date">{{ date }}</option>
                  </optgroup>
                </select>
                <span
                  v-if="monthLoading"
                  class="pointer-events-none absolute right-9 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-teal"
                >
                  加载中…
                </span>
              </div>

              <div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line/75 pt-3.5 text-[11px] text-muted">
                <span class="inline-flex items-center gap-1.5">
                  <Clock3 :size="12" :stroke-width="2.1" aria-hidden="true" />
                  {{ relativeTime(manifest?.updated_at) }}更新
                </span>
                <span class="font-mono text-[10px]">{{ months.length }} 个月 · {{ allDates.length }} 个快照</span>
              </div>
            </template>
          </div>
        </div>
      </div>
    </section>

    <!-- Monthly lazy-load error -->
    <div
      v-if="monthError"
      class="mt-4 flex flex-col gap-3 rounded-2xl border border-danger/25 bg-danger/[0.055] p-4 sm:flex-row sm:items-center sm:justify-between"
      role="alert"
    >
      <div class="flex items-start gap-2.5">
        <CircleAlert :size="18" :stroke-width="2.1" class="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
        <div>
          <p class="text-sm font-bold text-ink">未能加载 {{ failedDate ? failedDate.slice(0, 7) : '所选月份' }} 的数据</p>
          <p class="mt-0.5 text-xs leading-relaxed text-muted">{{ monthError }}</p>
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-2 pl-7 sm:pl-0">
        <button type="button" class="btn-secondary px-3 py-2 text-xs" data-testid="retry-month" @click="retryFailedMonth">
          <RefreshCw :size="13" :stroke-width="2.2" aria-hidden="true" />
          重试
        </button>
        <button type="button" class="btn-ghost px-3 py-2 text-xs" @click="clearMonthError">关闭</button>
      </div>
    </div>

    <!-- Initial load -->
    <template v-if="loading">
      <section class="mt-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4" aria-hidden="true">
        <div v-for="index in 4" :key="index" class="card p-5 sm:p-6">
          <div class="flex items-center justify-between">
            <div class="skeleton h-3 w-20" />
            <div class="skeleton h-8 w-8 rounded-xl" />
          </div>
          <div class="skeleton mt-5 h-8 w-24" />
          <div class="skeleton mt-3 h-3 w-32" />
        </div>
      </section>
      <section class="mt-5 grid gap-4 lg:grid-cols-12" aria-hidden="true">
        <div class="card min-h-[420px] p-6 lg:col-span-5">
          <div class="skeleton h-3 w-24" />
          <div class="skeleton mt-3 h-6 w-40" />
          <div class="mx-auto mt-12 h-48 w-48 rounded-full skeleton" />
        </div>
        <div class="card min-h-[420px] p-6 lg:col-span-7">
          <div class="skeleton h-3 w-24" />
          <div class="skeleton mt-3 h-6 w-48" />
          <div class="mt-10 space-y-4">
            <div v-for="index in 7" :key="index" class="flex items-center gap-3">
              <div class="skeleton h-3 w-24" />
              <div class="skeleton h-2.5 flex-1" :style="{ maxWidth: `${90 - index * 8}%` }" />
            </div>
          </div>
        </div>
      </section>
      <p class="sr-only" role="status">正在加载最新月份的数据…</p>
    </template>

    <!-- Initial error -->
    <section v-else-if="error" class="card mt-5 p-8 text-center sm:p-12" role="alert">
      <span class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-danger/10 text-danger">
        <WifiOff :size="25" :stroke-width="1.8" aria-hidden="true" />
      </span>
      <h2 class="mt-5 font-display text-xl font-extrabold tracking-[-0.025em] text-ink">数据暂时没有连上</h2>
      <p class="mx-auto mt-2 max-w-lg text-sm leading-7 text-muted">{{ error }}</p>
      <p class="mx-auto mt-1 max-w-lg text-xs leading-6 text-muted">
        请确认站点已部署 <code class="rounded bg-ink/5 px-1.5 py-0.5 font-mono">data/manifest.json</code>，或稍后重试。
      </p>
      <button type="button" class="btn-primary mt-5" data-testid="retry-init" @click="initialize">
        <RefreshCw :size="15" :stroke-width="2.2" aria-hidden="true" />
        重新加载
      </button>
    </section>

    <!-- Valid manifest, no snapshots yet -->
    <section v-else-if="!hasData" class="card mt-5 p-8 text-center sm:p-12">
      <span class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal/10 text-teal">
        <Radar :size="26" :stroke-width="1.8" aria-hidden="true" />
      </span>
      <p class="eyebrow mt-5">Waiting for first signal</p>
      <h2 class="mt-2 font-display text-2xl font-extrabold tracking-[-0.035em] text-ink">还没有可展示的快照</h2>
      <p class="mx-auto mt-2 max-w-lg text-sm leading-7 text-muted">
        数据文件已就绪，但还没有任何月份。请在 GitHub Actions 中手动运行一次
        <code class="rounded bg-ink/5 px-1.5 py-0.5 font-mono text-xs">Update GitHub data and deploy Pages</code>，
        或使用本地脚本生成第一份月度数据。
      </p>
      <button type="button" class="btn-primary mt-5" @click="emit('open-settings')">
        <SlidersHorizontal :size="15" :stroke-width="2.2" aria-hidden="true" />
        前往抓取设置
      </button>
    </section>

    <template v-else>
      <!-- Summary cards -->
      <section class="mt-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4" aria-label="所选日期的概览指标">
        <article
          v-for="stat in statCards"
          :key="stat.key"
          class="card relative overflow-hidden p-4 sm:p-6"
          data-testid="stat-card"
        >
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11.5px] font-bold text-muted sm:text-xs">{{ stat.label }}</span>
            <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl sm:h-8 sm:w-8" :class="stat.iconClass">
              <component :is="stat.icon" :size="15" :stroke-width="2.1" aria-hidden="true" />
            </span>
          </div>
          <div class="mt-3.5 flex min-w-0 items-end gap-1.5 sm:mt-4">
            <span
              v-if="stat.swatch"
              class="mb-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
              :style="{ backgroundColor: stat.swatch }"
              aria-hidden="true"
            />
            <span
              class="min-w-0 truncate font-display font-extrabold leading-none tracking-[-0.04em] text-ink"
              :class="stat.compact ? 'text-[22px] sm:text-[27px]' : 'text-[29px] sm:text-[34px]'"
              :title="stat.value"
            >
              {{ stat.value }}
            </span>
            <span v-if="stat.unit" class="mb-0.5 shrink-0 text-[11px] font-semibold text-muted">{{ stat.unit }}</span>
          </div>
          <p class="mt-2 text-[10.5px] leading-5 text-muted sm:mt-2.5 sm:text-[11px]" :title="stat.hint">
            {{ stat.hint }}
          </p>
        </article>
      </section>

      <!-- Charts -->
      <section class="mt-4 grid gap-4 lg:grid-cols-12" aria-label="所选日期的图表洞察">
        <article class="card flex min-h-[440px] flex-col p-5 sm:p-6 lg:col-span-5">
          <header class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="eyebrow">Distribution</p>
              <h2 class="mt-2 font-display text-[19px] font-extrabold leading-tight tracking-[-0.03em] text-ink">
                {{ donutTitle }}
              </h2>
              <p class="mt-1.5 text-xs text-muted">{{ donutDescription }}</p>
            </div>
            <div class="segmented shrink-0" role="group" aria-label="切换占比图维度">
              <button
                type="button"
                class="segmented-item"
                :class="{ 'segmented-item-active': chartDimension === 'language' }"
                :aria-pressed="chartDimension === 'language'"
                @click="chartDimension = 'language'"
              >
                语言
              </button>
              <button
                type="button"
                class="segmented-item"
                :class="{ 'segmented-item-active': chartDimension === 'category' }"
                :aria-pressed="chartDimension === 'category'"
                @click="chartDimension = 'category'"
              >
                分类
              </button>
            </div>
          </header>
          <div class="mt-4 flex flex-1 flex-col justify-center">
            <DonutChart
              v-if="projects.length"
              :projects="projects"
              :dimension="chartDimension"
            />
            <div v-else class="flex min-h-[260px] flex-col items-center justify-center text-center">
              <Layers3 :size="30" :stroke-width="1.6" class="text-muted/60" aria-hidden="true" />
              <p class="mt-3 text-sm font-bold text-ink">这个日期暂无项目可统计</p>
            </div>
          </div>
        </article>

        <article class="card flex min-h-[440px] flex-col p-5 sm:p-6 lg:col-span-7">
          <header class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="eyebrow">Momentum</p>
              <h2 class="mt-2 font-display text-[19px] font-extrabold leading-tight tracking-[-0.03em] text-ink">
                增长最快的项目
              </h2>
              <p class="mt-1.5 text-xs text-muted">{{ periodInfo.window }} Star 增量 · Top 10</p>
            </div>
            <span class="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-raised px-2.5 py-1.5 text-[10.5px] font-bold text-muted">
              <TrendingUp :size="12" :stroke-width="2.2" class="text-accent-text" aria-hidden="true" />
              {{ periodInfo.trend }}榜
            </span>
          </header>
          <div class="mt-3 flex flex-1 flex-col justify-center">
            <GrowthChart :projects="projects" :period="period" />
          </div>
        </article>
      </section>

      <!-- Project explorer -->
      <section id="explore" class="mt-8 scroll-mt-24 sm:mt-10" aria-labelledby="projects-title">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p class="eyebrow">Explore the signal</p>
            <h2 id="projects-title" class="section-title mt-2">项目雷达</h2>
            <p class="mt-1.5 text-sm text-muted">
              {{ formatDateLong(selectedDate) }} 收录的 {{ projects.length }} 个项目中，找到你想了解的那一个。
            </p>
          </div>
          <p class="inline-flex items-center gap-1.5 text-[11px] text-muted">
            <ListFilter :size="13" :stroke-width="2.1" aria-hidden="true" />
            列表筛选不会改变上方的当日图表
          </p>
        </div>

        <div class="card mt-5 p-4 sm:p-5">
          <div class="grid grid-cols-2 gap-3 xl:grid-cols-[minmax(260px,1fr)_190px_210px_auto]">
            <div class="relative col-span-2 xl:col-span-1">
              <Search
                :size="16"
                :stroke-width="2.1"
                class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                v-model="filters.query"
                type="search"
                class="input appearance-none pl-10 pr-10 [&::-webkit-search-cancel-button]:hidden"
                placeholder="搜索项目、简介、语言或标签…"
                aria-label="搜索项目"
                data-testid="project-search"
              />
              <button
                v-if="filters.query"
                type="button"
                class="absolute right-2.5 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-muted transition hover:bg-ink/5 hover:text-ink"
                aria-label="清空搜索关键词"
                @click="filters.query = ''"
              >
                <X :size="14" :stroke-width="2.2" aria-hidden="true" />
              </button>
            </div>

            <div class="min-w-0">
              <label for="filter-language" class="sr-only">按编程语言筛选</label>
              <select id="filter-language" v-model="filters.language" class="select" data-testid="filter-language">
                <option value="all">全部语言</option>
                <option v-for="choice in languageChoices" :key="choice.value" :value="choice.value">
                  {{ choice.label }} · {{ choice.count }}
                </option>
              </select>
            </div>

            <div class="min-w-0">
              <label for="filter-category" class="sr-only">按功能分类筛选</label>
              <select id="filter-category" v-model="filters.category" class="select" data-testid="filter-category">
                <option value="all">全部分类</option>
                <option v-for="choice in categoryChoices" :key="choice.value" :value="choice.value">
                  {{ choice.label }} · {{ choice.count }}
                </option>
              </select>
            </div>

            <div class="col-span-2 flex items-center xl:col-span-1">
              <button
                type="button"
                class="btn-ghost px-3 py-2 text-xs"
                :class="{ 'invisible pointer-events-none': !hasActiveFilters }"
                :disabled="!hasActiveFilters"
                data-testid="reset-filters"
                @click="resetFilters"
              >
                <RotateCcw :size="13" :stroke-width="2.1" aria-hidden="true" />
                重置筛选
              </button>
            </div>
          </div>

          <div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line/75 pt-4 text-xs text-muted">
            <span aria-live="polite">
              找到 <strong class="font-bold text-ink">{{ filteredProjects.length }}</strong> 个项目
              <template v-if="filteredProjects.length !== projects.length">（当日共 {{ projects.length }} 个）</template>
            </span>
            <div class="flex items-center gap-2">
              <label for="sort-projects" class="whitespace-nowrap text-[11px]">排序</label>
              <select id="sort-projects" v-model="filters.sort" class="select select-sm" data-testid="sort-projects">
                <option v-for="choice in sortChoices" :key="choice.value" :value="choice.value">
                  {{ choice.label }}
                </option>
              </select>
            </div>
          </div>
        </div>

        <div v-if="filteredProjects.length" class="mt-4 space-y-3">
          <ProjectCard
            v-for="(project, index) in visibleProjects"
            :key="project.url || project.name"
            :project="project"
            :rank="index + 1"
            :period="period"
          />
        </div>

        <div v-else class="card mt-4 flex flex-col items-center justify-center px-6 py-14 text-center">
          <span class="flex h-14 w-14 items-center justify-center rounded-2xl bg-raised text-muted">
            <SearchX :size="25" :stroke-width="1.8" aria-hidden="true" />
          </span>
          <h3 class="mt-4 font-display text-lg font-extrabold tracking-[-0.025em] text-ink">没有匹配的项目</h3>
          <p class="mt-1.5 max-w-sm text-sm leading-7 text-muted">
            试着减少关键词、放宽语言或分类条件，或者重置全部筛选。
          </p>
          <button type="button" class="btn-secondary mt-4" @click="resetFilters">
            <RotateCcw :size="14" :stroke-width="2.2" aria-hidden="true" />
            重置筛选
          </button>
        </div>

        <div v-if="remainingCount > 0" class="mt-5 flex flex-col items-center gap-2">
          <button
            type="button"
            class="btn-secondary"
            data-testid="show-more"
            @click="visibleCount += 8"
          >
            显示更多
            <span class="font-mono text-[10px] font-medium text-muted">还有 {{ remainingCount }} 个</span>
            <ChevronDown :size="15" :stroke-width="2.2" aria-hidden="true" />
          </button>
          <span class="text-[11px] text-muted">当前显示 {{ visibleProjects.length }} / {{ filteredProjects.length }}</span>
        </div>
        <p v-else-if="filteredProjects.length" class="mt-5 text-center text-[11px] text-muted">
          已显示全部 {{ filteredProjects.length }} 个项目
        </p>
      </section>
    </template>
  </main>
</template>

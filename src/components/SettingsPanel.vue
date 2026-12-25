<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import {
  ArrowUpRight,
  BrainCircuit,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Copy,
  CopyCheck,
  Download,
  Filter,
  Info,
  Layers3,
  LoaderCircle,
  LockKeyhole,
  Plus,
  RotateCcw,
  Save,
  Search,
  Star,
  TrendingUp,
  X,
} from '@lucide/vue'
import {
  configToJson,
  detectPresetName,
} from '../lib/config'
import {
  PERIOD_INFO,
  formatClock,
  formatDateTime,
} from '../lib/format'
import { actionsUrl } from '../lib/github'
import ToggleSwitch from './ToggleSwitch.vue'

const props = defineProps({
  form: {
    type: Object,
    required: true,
  },
  groups: {
    type: Array,
    default: () => [],
  },
  presets: {
    type: Array,
    default: () => [],
  },
  summary: {
    type: Array,
    default: () => [],
  },
  errors: {
    type: Array,
    default: () => [],
  },
  remote: {
    type: Object,
    required: true,
  },
  dirty: {
    type: Boolean,
    default: false,
  },
  draftRestored: {
    type: Boolean,
    default: false,
  },
  draftSavedAt: {
    type: String,
    default: '',
  },
  saving: {
    type: Boolean,
    default: false,
  },
  saveError: {
    type: String,
    default: '',
  },
  saveResult: {
    type: Object,
    default: null,
  },
})

const emit = defineEmits(['save', 'lock', 'apply-preset', 'discard'])

const PRESET_ICONS = { layers: Layers3, brain: BrainCircuit, filter: Filter }
const PERIOD_OPTIONS = [
  { value: 'day', label: '日榜', hint: '近 24 小时' },
  { value: 'week', label: '周榜', hint: '近 7 天' },
  { value: 'month', label: '月榜', hint: '近 30 天' },
]

const COMMON_LANGUAGES = [
  'Python', 'TypeScript', 'JavaScript', 'Go', 'Rust', 'Java', 'C++', 'C', 'C#', 'Shell',
  'Kotlin', 'Swift', 'Dart', 'PHP', 'Ruby', 'Scala', 'Elixir', 'Clojure', 'Haskell', 'Lua',
  'R', 'Julia', 'Zig', 'Nim', 'OCaml', 'Perl', 'Erlang', 'Groovy', 'F#', 'Visual Basic .NET',
  'HTML', 'CSS', 'Svelte', 'Vue', 'Astro', 'Jupyter Notebook', 'Markdown', 'Dockerfile',
  'HCL', 'Nix', 'Solidity', 'Move', 'Cairo', 'PowerShell', 'Vim Script', 'WebAssembly', 'Unknown',
]

const triggerOnSave = ref(false)
const languageQuery = ref('')
const customLanguage = ref('')
const copyState = ref('idle')
const downloadState = ref('idle')
let copyTimer = null
let downloadTimer = null

const activePresetName = computed(() => detectPresetName(props.form))
const nextVersion = computed(() => (Number(props.remote.config_version) || 0) + 1)
const enabledCategoryCount = computed(() => props.form.fetch.categories.filter((item) => item.enabled).length)
const selectedLanguageCount = computed(() => props.form.fetch.languages.length)
const currentPeriod = computed(() => PERIOD_INFO[props.form.fetch.trending_period] || PERIOD_INFO.day)

const groupedCategories = computed(() => props.groups.map((group) => ({
  name: group.name,
  categories: group.categories.map((category) => ({
    ...category,
    pref: props.form.fetch.categories.find((item) => item.id === category.id),
  })).filter((category) => category.pref),
})))

const languageChoices = computed(() => {
  const extras = props.form.fetch.languages.filter((language) => !COMMON_LANGUAGES.includes(language))
  return [...extras, ...COMMON_LANGUAGES]
})
const filteredLanguages = computed(() => {
  const needle = languageQuery.value.trim().toLowerCase()
  if (!needle) return languageChoices.value
  return languageChoices.value.filter((language) => language.toLowerCase().includes(needle))
})

function isLanguageSelected(language) {
  return props.form.fetch.languages.some((item) => item.toLowerCase() === language.toLowerCase())
}

function toggleLanguage(language) {
  const index = props.form.fetch.languages.findIndex((item) => item.toLowerCase() === language.toLowerCase())
  if (index >= 0) props.form.fetch.languages.splice(index, 1)
  else props.form.fetch.languages.push(language)
}

function addCustomLanguage() {
  const value = customLanguage.value.trim()
  if (!value) return
  if (!isLanguageSelected(value)) props.form.fetch.languages.push(value)
  customLanguage.value = ''
  languageQuery.value = ''
}

function toggleCategory(pref) {
  pref.enabled = !pref.enabled
}

function setAllCategories(enabled) {
  for (const pref of props.form.fetch.categories) pref.enabled = enabled
}

function splitKeywordInput(value, allowCommas = true) {
  const chunks = String(value).split(allowCommas ? /[\n,]+/ : /\n+/)
  const seen = new Set()
  const result = []
  for (const chunk of chunks) {
    const item = chunk.trim()
    if (!item) continue
    const key = item.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(item)
  }
  return result
}

function keywordModel(key, allowCommas = true) {
  return computed({
    get: () => (Array.isArray(props.form.fetch[key]) ? props.form.fetch[key].join('\n') : ''),
    set: (value) => {
      props.form.fetch[key] = splitKeywordInput(value, allowCommas)
    },
  })
}

const blocklistText = keywordModel('keyword_blocklist', true)
const regexText = keywordModel('keyword_blocklist_regex', false)
const allowlistText = keywordModel('keyword_allowlist', true)
const boostText = keywordModel('keyword_boost', true)

const regexIssues = computed(() => {
  const issues = []
  props.form.fetch.keyword_blocklist_regex.forEach((pattern, index) => {
    try {
      new RegExp(pattern, 'i')
    } catch (error) {
      issues.push({ index: index + 1, pattern, message: error.message })
    }
  })
  return issues
})

const draftStatus = computed(() => {
  if (!props.dirty) return '已与仓库同步'
  if (props.draftSavedAt) return `草稿已自动保存 ${formatClock(props.draftSavedAt)}`
  return '正在保存草稿…'
})

const commitHref = computed(() => {
  const url = String(props.saveResult?.commitUrl || '')
  return /^https:\/\/github\.com\//i.test(url) ? url : ''
})
const actionsHref = computed(() => actionsUrl(props.remote.owner, props.remote.repo))
const exportJson = computed(() => configToJson(props.form))

function submitSave() {
  if (props.saving) return
  emit('save', { trigger: triggerOnSave.value })
}

function fallbackCopy(text) {
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  area.style.pointerEvents = 'none'
  document.body.appendChild(area)
  area.select()
  const succeeded = document.execCommand('copy')
  area.remove()
  if (!succeeded) throw new Error('execCommand copy failed')
}

async function copyJson() {
  if (copyTimer) clearTimeout(copyTimer)
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(exportJson.value)
    } else {
      fallbackCopy(exportJson.value)
    }
    copyState.value = 'copied'
  } catch {
    try {
      fallbackCopy(exportJson.value)
      copyState.value = 'copied'
    } catch {
      copyState.value = 'failed'
    }
  }
  copyTimer = setTimeout(() => {
    copyState.value = 'idle'
  }, 2200)
}

function downloadJson() {
  if (downloadTimer) clearTimeout(downloadTimer)
  const blob = new Blob([exportJson.value], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'scraper.json'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
  downloadState.value = 'done'
  downloadTimer = setTimeout(() => {
    downloadState.value = 'idle'
  }, 2200)
}

onBeforeUnmount(() => {
  if (copyTimer) clearTimeout(copyTimer)
  if (downloadTimer) clearTimeout(downloadTimer)
})
</script>

<template>
  <main class="page-container py-6 sm:py-8 lg:py-10">
    <!-- Page header -->
    <div class="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <span class="eyebrow">Control room</span>
          <span class="rounded-full border border-line bg-surface px-2.5 py-1 text-[10px] font-bold leading-none text-muted">
            {{ activePresetName }}
          </span>
          <span
            class="inline-flex items-center gap-1.5 text-[10.5px] font-bold"
            :class="dirty ? 'text-warn' : 'text-muted'"
            data-testid="dirty-status"
          >
            <span class="h-1.5 w-1.5 rounded-full" :class="dirty ? 'bg-warn' : 'bg-teal'" aria-hidden="true" />
            {{ draftStatus }}
          </span>
        </div>
        <h1 class="display-title mt-3 text-[32px] sm:text-[38px]">抓取设置</h1>
        <p class="mt-2 max-w-2xl text-sm leading-7 text-muted">
          把想追踪的语言、领域和质量规则写进仓库。保存会生成新的 commit，下一次抓取将读取这份配置。
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span class="inline-flex max-w-full items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-2 font-mono text-[11px] text-muted">
          <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-teal" aria-hidden="true" />
          <span class="truncate">{{ remote.owner }}/{{ remote.repo }} @ {{ remote.branch }}</span>
        </span>
        <button
          type="button"
          class="btn-danger"
          :disabled="saving"
          data-testid="lock-button"
          @click="emit('lock')"
        >
          <LockKeyhole :size="14" :stroke-width="2.2" aria-hidden="true" />
          清除凭据并锁定
        </button>
      </div>
    </div>

    <!-- Draft restored banner -->
    <div
      v-if="draftRestored"
      class="mt-5 flex flex-col gap-3 rounded-2xl border border-teal/25 bg-teal/[0.07] p-4 sm:flex-row sm:items-center sm:justify-between"
      role="status"
      data-testid="draft-banner"
    >
      <div class="flex items-start gap-2.5">
        <Info :size="17" :stroke-width="2.1" class="mt-0.5 shrink-0 text-teal" aria-hidden="true" />
        <p class="text-xs leading-6 text-ink">
          <strong class="font-bold">已恢复本机草稿</strong>
          <span v-if="draftSavedAt" class="text-muted">（保存于 {{ formatDateTime(draftSavedAt) }}）</span>。
          草稿不包含 Token；它可能不同于仓库中的当前配置。
        </p>
      </div>
      <button type="button" class="btn-secondary shrink-0 px-3 py-1.5 text-xs" data-testid="use-remote-config" @click="emit('discard')">
        改用仓库配置
      </button>
    </div>

    <div class="mt-6 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
      <fieldset :disabled="saving" class="min-w-0 space-y-5 border-0 p-0">
        <!-- Presets -->
        <section class="card p-5 sm:p-6" aria-labelledby="presets-title">
          <div class="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p class="eyebrow">Start from a preset</p>
              <h2 id="presets-title" class="mt-2 font-display text-[19px] font-extrabold tracking-[-0.03em] text-ink">一键模板</h2>
            </div>
            <p class="text-[11px] leading-5 text-muted">先进入本地草稿；点击保存后才会覆盖仓库。</p>
          </div>
          <div class="mt-4 grid gap-3 md:grid-cols-3">
            <button
              v-for="preset in presets"
              :key="preset.id"
              type="button"
              class="group relative flex min-h-[148px] flex-col rounded-2xl border p-4 text-left transition duration-200"
              :class="activePresetName === preset.name
                ? 'border-ink bg-raised shadow-sm dark:border-accent/70'
                : 'border-line bg-surface hover:-translate-y-0.5 hover:border-ink/25 hover:bg-raised/70'"
              :aria-pressed="activePresetName === preset.name"
              :data-testid="`preset-${preset.id}`"
              @click="emit('apply-preset', preset.id)"
            >
              <span class="flex items-center justify-between">
                <span
                  class="flex h-9 w-9 items-center justify-center rounded-xl"
                  :style="{
                    backgroundColor: `color-mix(in srgb, ${preset.accent} 18%, transparent)`,
                    color: `color-mix(in srgb, ${preset.accent} 62%, rgb(var(--ink)))`,
                  }"
                >
                  <component :is="PRESET_ICONS[preset.icon] || Layers3" :size="17" :stroke-width="2.1" aria-hidden="true" />
                </span>
                <span
                  v-if="activePresetName === preset.name"
                  class="inline-flex items-center gap-1 text-[10px] font-bold text-teal"
                >
                  <Check :size="12" :stroke-width="2.6" aria-hidden="true" />
                  当前
                </span>
              </span>
              <span class="mt-3 font-display text-[15px] font-extrabold tracking-[-0.02em] text-ink">{{ preset.name }}</span>
              <span class="mt-1.5 text-[11.5px] leading-5 text-muted">{{ preset.tagline }}</span>
            </button>
          </div>
        </section>

        <!-- 01: scale + ranking -->
        <section class="card overflow-hidden" aria-labelledby="scale-title">
          <header class="flex items-start gap-3 border-b border-line/70 px-5 py-5 sm:px-6">
            <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-ink font-mono text-[10px] font-bold text-surface dark:bg-accent dark:text-accent-ink">01</span>
            <div>
              <h2 id="scale-title" class="font-display text-[18px] font-extrabold tracking-[-0.025em] text-ink">规模与排序</h2>
              <p class="mt-1 text-xs leading-6 text-muted">决定每轮看多少项目、按哪个维度排序，以及新增 Star 的统计口径。</p>
            </div>
          </header>

          <div class="space-y-5 p-5 sm:p-6">
            <div>
              <p class="field-label">排序主维度</p>
              <div class="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  class="rounded-2xl border p-4 text-left transition"
                  :class="form.fetch.rank_by === 'stars'
                    ? 'border-ink bg-raised shadow-sm dark:border-accent/70'
                    : 'border-line bg-surface hover:border-ink/25 hover:bg-raised/60'"
                  :aria-pressed="form.fetch.rank_by === 'stars'"
                  data-testid="rank-stars"
                  @click="form.fetch.rank_by = 'stars'"
                >
                  <span class="flex items-center justify-between gap-3">
                    <span class="inline-flex items-center gap-2 text-sm font-bold text-ink">
                      <Star :size="15" :stroke-width="2.1" class="text-teal" aria-hidden="true" />
                      Stars 总量
                    </span>
                    <span
                      class="flex h-5 w-5 items-center justify-center rounded-full border"
                      :class="form.fetch.rank_by === 'stars' ? 'border-ink bg-ink text-surface dark:border-accent dark:bg-accent dark:text-accent-ink' : 'border-line'"
                    >
                      <Check v-if="form.fetch.rank_by === 'stars'" :size="12" :stroke-width="2.8" aria-hidden="true" />
                    </span>
                  </span>
                  <span class="mt-1.5 block text-[11.5px] leading-5 text-muted">
                    按累计 Star 排序；分类权重与加分词会乘入最终排序得分，默认均为中性。
                  </span>
                </button>
                <button
                  type="button"
                  class="rounded-2xl border p-4 text-left transition"
                  :class="form.fetch.rank_by === 'trending_stars'
                    ? 'border-ink bg-raised shadow-sm dark:border-accent/70'
                    : 'border-line bg-surface hover:border-ink/25 hover:bg-raised/60'"
                  :aria-pressed="form.fetch.rank_by === 'trending_stars'"
                  data-testid="rank-trending"
                  @click="form.fetch.rank_by = 'trending_stars'"
                >
                  <span class="flex items-center justify-between gap-3">
                    <span class="inline-flex items-center gap-2 text-sm font-bold text-ink">
                      <TrendingUp :size="15" :stroke-width="2.1" class="text-teal" aria-hidden="true" />
                      周期新增 Star
                    </span>
                    <span
                      class="flex h-5 w-5 items-center justify-center rounded-full border"
                      :class="form.fetch.rank_by === 'trending_stars' ? 'border-ink bg-ink text-surface dark:border-accent dark:bg-accent dark:text-accent-ink' : 'border-line'"
                    >
                      <Check v-if="form.fetch.rank_by === 'trending_stars'" :size="12" :stroke-width="2.8" aria-hidden="true" />
                    </span>
                  </span>
                  <span class="mt-1.5 block text-[11.5px] leading-5 text-muted">
                    按所选周期的新增 Star 排序；首轮没有历史基线时按总 Stars 作为同分兜底。
                  </span>
                </button>
              </div>
            </div>

            <div class="flex flex-col gap-3 rounded-2xl border border-line bg-raised/65 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div class="min-w-0">
                <p class="text-xs font-bold text-ink">新增 Star 统计口径</p>
                <p class="mt-1 text-[11px] leading-5 text-muted">
                  基于历史快照计算：{{ currentPeriod.window }}的 Star 净增长，也会影响「最低新增 Star」门槛与列表排序。
                </p>
              </div>
              <div class="segmented shrink-0" role="group" aria-label="新增 Star 统计口径">
                <button
                  v-for="option in PERIOD_OPTIONS"
                  :key="option.value"
                  type="button"
                  class="segmented-item"
                  :class="{ 'segmented-item-active': form.fetch.trending_period === option.value }"
                  :aria-pressed="form.fetch.trending_period === option.value"
                  :data-testid="`period-${option.value}`"
                  :title="option.hint"
                  @click="form.fetch.trending_period = option.value"
                >
                  {{ option.label }}
                </button>
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-3">
              <div>
                <label for="global-limit" class="field-label">全局条数上限</label>
                <input
                  id="global-limit"
                  v-model.number="form.fetch.global_limit"
                  type="number"
                  class="input font-mono"
                  min="1"
                  max="500"
                  step="1"
                  data-testid="global-limit"
                />
                <div class="mt-2 flex flex-wrap gap-1.5" aria-label="全局条数快捷选项">
                  <button
                    v-for="presetValue in [10, 20, 30, 50, 100]"
                    :key="presetValue"
                    type="button"
                    class="chip px-2.5 py-1 font-mono text-[10.5px]"
                    :class="{ 'chip-active': form.fetch.global_limit === presetValue }"
                    @click="form.fetch.global_limit = presetValue"
                  >
                    {{ presetValue }}
                  </button>
                </div>
              </div>
              <div>
                <label for="language-limit" class="field-label">每语言配额上限</label>
                <input
                  id="language-limit"
                  v-model.number="form.fetch.per_language_limit"
                  type="number"
                  class="input font-mono"
                  min="1"
                  max="500"
                  step="1"
                  data-testid="per-language-limit"
                />
                <p class="field-hint">同一编程语言最多入选的数量，防止单一语言霸榜。</p>
              </div>
              <div>
                <label for="category-limit" class="field-label">每分类配额上限</label>
                <input
                  id="category-limit"
                  v-model.number="form.fetch.per_category_limit"
                  type="number"
                  class="input font-mono"
                  min="1"
                  max="500"
                  step="1"
                  data-testid="per-category-limit"
                />
                <p class="field-hint">同一功能分类最多入选的数量，让榜单覆盖更多领域。</p>
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="created-window" class="field-label">按创建时间过滤</label>
                <div class="relative">
                  <input
                    id="created-window"
                    v-model.number="form.fetch.created_within_days"
                    type="number"
                    class="input pr-12 font-mono"
                    min="0"
                    max="3650"
                    step="1"
                  />
                  <span class="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-muted">天</span>
                </div>
                <p class="field-hint">仅保留最近 N 天内创建的仓库；填 0 表示不限。</p>
              </div>
              <div>
                <label for="pushed-window" class="field-label">按最近活跃时间过滤</label>
                <div class="relative">
                  <input
                    id="pushed-window"
                    v-model.number="form.fetch.pushed_within_days"
                    type="number"
                    class="input pr-12 font-mono"
                    min="0"
                    max="3650"
                    step="1"
                  />
                  <span class="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-muted">天</span>
                </div>
                <p class="field-hint">按 <code class="font-mono text-[11px]">pushed_at</code> 过滤；填 0 表示不限。</p>
              </div>
            </div>

            <details class="group rounded-2xl border border-line bg-raised/65">
              <summary class="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-xs font-bold text-ink">
                高级抓取范围
                <ChevronDown :size="15" :stroke-width="2.2" class="text-muted transition duration-200 group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div class="grid gap-4 border-t border-line/70 p-4 sm:grid-cols-2">
                <div>
                  <label for="max-candidates" class="field-label">候选池上限</label>
                  <input id="max-candidates" v-model.number="form.fetch.max_candidates" type="number" class="input font-mono" min="1" max="1000" step="1" />
                  <p class="field-hint">本地过滤前的候选仓库数量，最多 1,000（GitHub Search 上限）。</p>
                </div>
                <div>
                  <label for="max-pages" class="field-label">最大搜索页数</label>
                  <input id="max-pages" v-model.number="form.fetch.max_pages" type="number" class="input font-mono" min="1" max="10" step="1" />
                  <p class="field-hint">每页 100 条；页数越少，消耗的 Search API 配额越少。</p>
                </div>
              </div>
            </details>
          </div>
        </section>

        <!-- 02: languages, categories, shapes -->
        <section class="card overflow-hidden" aria-labelledby="scope-title">
          <header class="flex items-start gap-3 border-b border-line/70 px-5 py-5 sm:px-6">
            <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-ink font-mono text-[10px] font-bold text-surface dark:bg-accent dark:text-accent-ink">02</span>
            <div>
              <h2 id="scope-title" class="font-display text-[18px] font-extrabold tracking-[-0.025em] text-ink">语言、领域与形态</h2>
              <p class="mt-1 text-xs leading-6 text-muted">用白名单或黑名单约束编程语言，给启用的功能领域分配排序权重。</p>
            </div>
          </header>

          <div class="space-y-5 p-5 sm:p-6">
            <!-- Language filter -->
            <div>
              <div class="grid gap-4 sm:grid-cols-[220px_minmax(0,1fr)] sm:items-end">
                <div>
                  <label for="language-mode" class="field-label">语言筛选策略</label>
                  <select id="language-mode" v-model="form.fetch.language_mode" class="select" data-testid="language-mode">
                    <option value="all">不限语言</option>
                    <option value="whitelist">仅抓白名单</option>
                    <option value="blacklist">排除黑名单</option>
                  </select>
                </div>
                <p class="text-[11.5px] leading-6 text-muted sm:pb-1">
                  {{
                    form.fetch.language_mode === 'all'
                      ? '不按编程语言预过滤；仓库的主要语言由 GitHub 判定。'
                      : form.fetch.language_mode === 'whitelist'
                        ? `只保留已选语言，当前已选 ${selectedLanguageCount} 种，至少需要选择一种。`
                        : `排除已选语言，当前排除 ${selectedLanguageCount} 种；未选择时不排除任何语言。`
                  }}
                </p>
              </div>

              <div v-if="form.fetch.language_mode !== 'all'" class="mt-4 rounded-2xl border border-line bg-raised/60 p-4">
                <div v-if="form.fetch.languages.length" class="flex flex-wrap gap-1.5" aria-label="已选语言">
                  <span
                    v-for="language in form.fetch.languages"
                    :key="language"
                    class="inline-flex items-center gap-1 rounded-full border border-ink/15 bg-ink px-2.5 py-1 text-[11px] font-semibold text-surface dark:border-accent/30 dark:bg-accent dark:text-accent-ink"
                  >
                    {{ language }}
                    <button
                      type="button"
                      class="inline-flex h-4 w-4 items-center justify-center rounded-full opacity-70 transition hover:bg-white/15 hover:opacity-100"
                      :aria-label="`移除 ${language}`"
                      @click="toggleLanguage(language)"
                    >
                      <X :size="11" :stroke-width="2.4" aria-hidden="true" />
                    </button>
                  </span>
                </div>
                <p v-else class="text-[11.5px] text-muted">尚未选择任何语言。</p>

                <div class="relative mt-3">
                  <Search :size="15" :stroke-width="2.1" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
                  <input
                    v-model="languageQuery"
                    type="search"
                    class="input pl-9"
                    placeholder="搜索并添加语言，例如 Rust、Jupyter Notebook…"
                    aria-label="搜索可选编程语言"
                    data-testid="language-search"
                    @keydown.enter.prevent
                  />
                </div>

                <div class="thin-scrollbar mt-3 flex max-h-[190px] flex-wrap gap-1.5 overflow-y-auto p-0.5" role="group" aria-label="可选编程语言">
                  <button
                    v-for="language in filteredLanguages"
                    :key="language"
                    type="button"
                    class="chip"
                    :class="{ 'chip-active': isLanguageSelected(language) }"
                    :aria-pressed="isLanguageSelected(language)"
                    @click="toggleLanguage(language)"
                  >
                    <Check v-if="isLanguageSelected(language)" :size="11" :stroke-width="2.8" aria-hidden="true" />
                    {{ language }}
                  </button>
                  <p v-if="!filteredLanguages.length" class="px-1 py-2 text-xs text-muted">
                    列表中没有 “{{ languageQuery }}”，可以在下方手动添加 GitHub 使用的语言名称。
                  </p>
                </div>

                <div class="mt-3 flex flex-col gap-2 border-t border-line/70 pt-3 sm:flex-row">
                  <input
                    v-model="customLanguage"
                    type="text"
                    class="input min-w-0 flex-1 py-2 text-xs"
                    placeholder="其他语言：输入 GitHub 语言名后添加"
                    aria-label="手动添加语言"
                    @keydown.enter.prevent="addCustomLanguage"
                  />
                  <button type="button" class="btn-secondary shrink-0 px-3 py-2 text-xs" @click="addCustomLanguage">
                    <Plus :size="13" :stroke-width="2.3" aria-hidden="true" />
                    添加
                  </button>
                </div>
              </div>
            </div>

            <!-- Categories -->
            <div class="border-t border-line/75 pt-5">
              <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 class="text-sm font-bold text-ink">功能 / 领域分类与权重</h3>
                  <p class="mt-1 max-w-2xl text-[11.5px] leading-6 text-muted">
                    启用的分类才会参与关键词归类；未命中任何启用分类的项目会被跳过。权重范围 0.1–100，默认 1.0。
                  </p>
                </div>
                <div class="flex shrink-0 items-center gap-1.5">
                  <span class="mr-1 font-mono text-[10.5px] text-muted">{{ enabledCategoryCount }}/{{ form.fetch.categories.length }}</span>
                  <button type="button" class="chip px-2.5 py-1" @click="setAllCategories(true)">全选</button>
                  <button type="button" class="chip px-2.5 py-1" @click="setAllCategories(false)">清空</button>
                </div>
              </div>

              <div class="mt-4 space-y-3">
                <div
                  v-for="group in groupedCategories"
                  :key="group.name"
                  class="rounded-2xl border border-line bg-raised/55 p-3.5 sm:p-4"
                >
                  <div class="flex items-center justify-between">
                    <h4 class="text-[11px] font-bold tracking-[0.04em] text-muted">{{ group.name }}</h4>
                    <span class="font-mono text-[10px] text-muted/70">{{ group.categories.length }} 个领域</span>
                  </div>
                  <div class="mt-3 grid gap-2 md:grid-cols-2">
                    <div
                      v-for="category in group.categories"
                      :key="category.id"
                      class="flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2 transition"
                      :class="category.pref.enabled
                        ? 'border-line bg-surface shadow-sm'
                        : 'border-transparent bg-ink/[0.025] opacity-65 dark:bg-white/[0.025]'"
                      :data-testid="`category-row-${category.id}`"
                    >
                      <button
                        type="button"
                        role="checkbox"
                        :aria-checked="category.pref.enabled"
                        :aria-label="`启用 ${category.label}`"
                        class="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md border transition"
                        :class="category.pref.enabled
                          ? 'border-ink bg-ink text-surface dark:border-accent dark:bg-accent dark:text-accent-ink'
                          : 'border-line bg-surface'"
                        @click="toggleCategory(category.pref)"
                      >
                        <Check v-if="category.pref.enabled" :size="11" :stroke-width="3" aria-hidden="true" />
                      </button>
                      <span class="h-2 w-2 shrink-0 rounded-full" :style="{ backgroundColor: category.color }" aria-hidden="true" />
                      <button
                        type="button"
                        class="min-w-0 flex-1 truncate text-left text-xs font-semibold text-ink"
                        :title="category.label"
                        @click="toggleCategory(category.pref)"
                      >
                        {{ category.label }}
                      </button>
                      <span class="shrink-0 font-mono text-[10px] text-muted" aria-hidden="true">×</span>
                      <input
                        v-model.number="category.pref.weight"
                        type="number"
                        class="input-sm w-[60px] shrink-0 px-2 py-1 text-right font-mono text-[11px]"
                        min="0.1"
                        max="100"
                        step="0.1"
                        :disabled="!category.pref.enabled"
                        :aria-label="`${category.label} 权重`"
                      />
                    </div>
                  </div>
                </div>
              </div>
              <p class="mt-3 text-[10.5px] leading-5 text-muted">
                排序得分 = 主维度数值 × 分类权重 ×（1 + 命中的不同加分词数 × 加分系数）。权重为 1、加分为 0 时，排序等同于纯 Stars / 纯新增。
              </p>
            </div>

            <!-- Repository shapes -->
            <div class="border-t border-line/75 pt-5">
              <h3 class="text-sm font-bold text-ink">仓库形态开关</h3>
              <p class="mt-1 text-[11.5px] leading-6 text-muted">默认只保留原创、活跃且像“产品”的仓库；开启后才会把对应形态纳入候选。</p>
              <div class="mt-4 grid gap-3 sm:grid-cols-2">
                <div class="flex items-start justify-between gap-3 rounded-2xl border border-line bg-raised/60 p-3.5">
                  <div class="min-w-0">
                    <p class="text-xs font-bold text-ink">包含 Fork 仓库</p>
                    <p class="mt-1 text-[11px] leading-5 text-muted">允许 GitHub 标记为 fork 的副本进入候选。</p>
                  </div>
                  <ToggleSwitch v-model="form.fetch.include_forks" label="包含 Fork 仓库" />
                </div>
                <div class="flex items-start justify-between gap-3 rounded-2xl border border-line bg-raised/60 p-3.5">
                  <div class="min-w-0">
                    <p class="text-xs font-bold text-ink">包含归档仓库</p>
                    <p class="mt-1 text-[11px] leading-5 text-muted">允许已标记为 archived 的仓库进入候选。</p>
                  </div>
                  <ToggleSwitch v-model="form.fetch.include_archived" label="包含归档仓库" />
                </div>
                <div class="flex items-start justify-between gap-3 rounded-2xl border border-line bg-raised/60 p-3.5">
                  <div class="min-w-0">
                    <p class="text-xs font-bold text-ink">包含 Awesome / 教程 / 书单</p>
                    <p class="mt-1 text-[11px] leading-5 text-muted">允许以资源列表、课程或书单为主的纯文档仓库。</p>
                  </div>
                  <ToggleSwitch v-model="form.fetch.include_awesome" label="包含 Awesome 列表、教程与书单" />
                </div>
                <div class="flex items-start justify-between gap-3 rounded-2xl border border-line bg-raised/60 p-3.5">
                  <div class="min-w-0">
                    <p class="text-xs font-bold text-ink">包含模板 / 脚手架</p>
                    <p class="mt-1 text-[11px] leading-5 text-muted">允许项目模板、boilerplate、starter kit 与脚手架。</p>
                  </div>
                  <ToggleSwitch v-model="form.fetch.include_templates" label="包含模板与脚手架" />
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- 03: quality + keywords -->
        <section class="card overflow-hidden" aria-labelledby="quality-title">
          <header class="flex items-start gap-3 border-b border-line/70 px-5 py-5 sm:px-6">
            <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-ink font-mono text-[10px] font-bold text-surface dark:bg-accent dark:text-accent-ink">03</span>
            <div>
              <h2 id="quality-title" class="font-display text-[18px] font-extrabold tracking-[-0.025em] text-ink">质量门槛与关键词去噪</h2>
              <p class="mt-1 text-xs leading-6 text-muted">用数字门槛和关键词规则过滤空壳、教程、面试题与营销仓库。</p>
            </div>
          </header>

          <div class="space-y-5 p-5 sm:p-6">
            <div class="grid gap-4 sm:grid-cols-3">
              <div>
                <label for="min-stars" class="field-label">最低 Star 数</label>
                <input id="min-stars" v-model.number="form.fetch.min_stars" type="number" class="input font-mono" min="0" step="1" />
                <p class="field-hint">低于此值的仓库直接排除。</p>
              </div>
              <div>
                <label for="min-forks" class="field-label">最低 Fork 数</label>
                <input id="min-forks" v-model.number="form.fetch.min_forks" type="number" class="input font-mono" min="0" step="1" />
                <p class="field-hint">用于过滤只有关注度、没有实际使用者的项目。</p>
              </div>
              <div>
                <label for="min-today-stars" class="field-label">最低新增 Star 数</label>
                <input id="min-today-stars" v-model.number="form.fetch.min_today_stars" type="number" class="input font-mono" min="0" step="1" data-testid="min-today-stars" />
                <p class="field-hint">按当前「{{ currentPeriod.window }}」口径；首轮无历史基线时新增为 0。</p>
              </div>
            </div>

            <div class="flex items-start justify-between gap-4 rounded-2xl border border-line bg-raised/60 p-4">
              <div class="min-w-0">
                <p class="text-xs font-bold text-ink">过滤没有 description 的空壳仓库</p>
                <p class="mt-1 text-[11px] leading-5 text-muted">关闭后，简介为空但命中分类关键词的仓库仍可入选。</p>
              </div>
              <ToggleSwitch v-model="form.fetch.require_description" label="过滤没有 description 的空壳仓库" />
            </div>

            <div class="grid gap-4 md:grid-cols-2">
              <div>
                <label for="keyword-blocklist" class="field-label">关键词黑名单</label>
                <textarea
                  id="keyword-blocklist"
                  v-model="blocklistText"
                  class="textarea font-mono text-xs"
                  rows="4"
                  placeholder="interview&#10;leetcode&#10;roadmap"
                />
                <p class="field-hint">逗号或换行分隔，不区分大小写；项目名称、简介或标签包含任一关键词即排除。</p>
              </div>
              <div>
                <label for="keyword-blocklist-regex" class="field-label">正则黑名单</label>
                <textarea
                  id="keyword-blocklist-regex"
                  v-model="regexText"
                  class="textarea font-mono text-xs"
                  :class="{ '!border-danger/70 !ring-danger/10': regexIssues.length }"
                  rows="4"
                  placeholder="\b(awesome|course|tutorial)\b"
                  spellcheck="false"
                  data-testid="regex-blocklist"
                />
                <p class="field-hint">每行一条正则，不区分大小写；请使用同时兼容 Python 与 JavaScript 的常见语法。</p>
                <ul v-if="regexIssues.length" class="mt-2 space-y-1 text-[11px] leading-5 text-danger" role="alert">
                  <li v-for="issue in regexIssues" :key="issue.index">
                    第 {{ issue.index }} 条无效：{{ issue.message }}
                  </li>
                </ul>
              </div>
              <div>
                <label for="keyword-allowlist" class="field-label">必含关键词（白名单）</label>
                <textarea
                  id="keyword-allowlist"
                  v-model="allowlistText"
                  class="textarea font-mono text-xs"
                  rows="4"
                  placeholder="llm&#10;agent&#10;rag"
                />
                <p class="field-hint">逗号或换行分隔；项目须至少命中其中一个。留空表示不要求。</p>
              </div>
              <div>
                <div class="flex items-end justify-between gap-3">
                  <label for="keyword-boost" class="field-label !mb-0">加分关键词</label>
                  <span class="mb-1.5 inline-flex items-center gap-1.5">
                    <span class="text-[10.5px] text-muted">每命中一个 +</span>
                    <input
                      v-model.number="form.fetch.keyword_boost_weight"
                      type="number"
                      class="input-sm w-[68px] px-2 py-1 text-right font-mono text-[11px]"
                      min="0"
                      max="100"
                      step="1"
                      aria-label="加分关键词系数（百分比）"
                      data-testid="boost-weight"
                    />
                    <span class="text-[10.5px] text-muted">%</span>
                  </span>
                </div>
                <textarea
                  id="keyword-boost"
                  v-model="boostText"
                  class="textarea mt-2 font-mono text-xs"
                  rows="4"
                  placeholder="agent&#10;rag&#10;mcp"
                />
                <p class="field-hint">命中的不同关键词会乘入排序得分。设为 0% 或留空时不产生加分。</p>
              </div>
            </div>
          </div>
        </section>

        <!-- 04: storage -->
        <section class="card overflow-hidden" aria-labelledby="storage-title">
          <header class="flex items-start gap-3 border-b border-line/70 px-5 py-5 sm:px-6">
            <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-ink font-mono text-[10px] font-bold text-surface dark:bg-accent dark:text-accent-ink">04</span>
            <div>
              <h2 id="storage-title" class="font-display text-[18px] font-extrabold tracking-[-0.025em] text-ink">分片与在线保留</h2>
              <p class="mt-1 text-xs leading-6 text-muted">按月写入 JSON；单月体积过大时自动拆分为 part 文件，控制 Pages 站点体积。</p>
            </div>
          </header>
          <div class="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
            <div>
              <label for="shard-threshold" class="field-label">单分片体积阈值</label>
              <div class="relative">
                <input id="shard-threshold" v-model.number="form.storage.shard_threshold_mb" type="number" class="input pr-12 font-mono" min="0.1" max="90" step="0.5" />
                <span class="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-muted">MB</span>
              </div>
              <p class="field-hint">超过阈值时自动拆成 <code class="font-mono text-[11px]">YYYY-MM_partN.json</code>；最大 90 MB，默认 5 MB。</p>
            </div>
            <div>
              <label for="retention-months" class="field-label">在线保留最近 N 个月</label>
              <div class="relative">
                <input id="retention-months" v-model.number="form.storage.retention_months" type="number" class="input pr-12 font-mono" min="0" max="120" step="1" />
                <span class="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-muted">月</span>
              </div>
              <p class="field-hint">0 表示不清理。超出保留期的月份会被删除，可在此之前迁出到 GitHub Releases 作为归档。</p>
            </div>
          </div>
        </section>
      </fieldset>

      <!-- Sticky summary + save -->
      <aside
        class="thin-scrollbar space-y-4 xl:sticky xl:top-24 xl:max-h-[calc(100vh-7rem)] xl:overflow-y-auto xl:overscroll-contain xl:pr-1"
        aria-label="规则摘要与保存"
      >
        <section class="card p-5 sm:p-6">
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="eyebrow">Live summary</p>
              <h2 class="mt-2 font-display text-[19px] font-extrabold tracking-[-0.03em] text-ink">规则摘要</h2>
            </div>
            <span class="rounded-full border border-line bg-raised px-2.5 py-1 font-mono text-[10px] font-medium text-muted">
              仓库 v{{ remote.config_version }}
            </span>
          </div>
          <dl class="mt-4 divide-y divide-line/70">
            <div v-for="row in summary" :key="row.key" class="py-3 first:pt-1 last:pb-1">
              <dt class="text-[10.5px] font-bold tracking-[0.05em] text-muted">{{ row.label }}</dt>
              <dd class="mt-1 text-[12.5px] font-bold leading-5 text-ink">{{ row.value }}</dd>
              <dd class="mt-0.5 text-[10.5px] leading-5 text-muted">{{ row.hint }}</dd>
            </div>
          </dl>
          <p class="mt-3 flex items-start gap-1.5 border-t border-line/70 pt-3 text-[10.5px] leading-5 text-muted">
            <Info :size="13" :stroke-width="2.1" class="mt-0.5 shrink-0" aria-hidden="true" />
            摘要随编辑实时更新；未保存前不会影响仓库或线上抓取。
          </p>
        </section>

        <section class="card p-5 sm:p-6" aria-labelledby="save-title">
          <div class="flex items-center justify-between gap-3">
            <h2 id="save-title" class="font-display text-[18px] font-extrabold tracking-[-0.025em] text-ink">写入仓库</h2>
            <span
              class="inline-flex items-center gap-1.5 text-[10.5px] font-bold"
              :class="dirty ? 'text-warn' : 'text-muted'"
            >
              <span class="h-1.5 w-1.5 rounded-full" :class="dirty ? 'bg-warn' : 'bg-teal'" aria-hidden="true" />
              {{ dirty ? '未保存' : '已同步' }}
            </span>
          </div>
          <p class="mt-2 text-[11.5px] leading-6 text-muted">
            将覆盖 <code class="font-mono text-[10.5px] text-ink">config/scraper.json</code> 为
            <strong class="font-bold text-ink"> v{{ nextVersion }}</strong>。遇到 409 / 422 冲突会重新读取最新 SHA 并自动重试一次。
          </p>

          <div
            v-if="errors.length"
            class="mt-3 rounded-2xl border border-danger/25 bg-danger/[0.06] p-3.5"
            role="alert"
            data-testid="form-errors"
          >
            <p class="flex items-center gap-1.5 text-xs font-bold text-danger">
              <CircleAlert :size="14" :stroke-width="2.2" aria-hidden="true" />
              请先修正 {{ errors.length }} 项，再保存
            </p>
            <ul class="thin-scrollbar mt-2 max-h-40 list-disc space-y-1 overflow-y-auto pl-4 text-[11px] leading-5 text-danger">
              <li v-for="message in errors" :key="message">{{ message }}</li>
            </ul>
          </div>

          <div
            v-if="saveError"
            class="mt-3 flex items-start gap-2.5 rounded-2xl border border-danger/25 bg-danger/[0.06] p-3.5 text-xs leading-6 text-danger"
            role="alert"
            data-testid="save-error"
          >
            <CircleAlert :size="16" :stroke-width="2.1" class="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{{ saveError }}</span>
          </div>

          <div
            v-if="saveResult"
            class="mt-3 rounded-2xl border border-teal/25 bg-teal/[0.07] p-4"
            role="status"
            data-testid="save-result"
          >
            <p class="flex items-center gap-2 text-sm font-bold text-ink">
              <CircleCheck :size="17" :stroke-width="2.2" class="shrink-0 text-teal" aria-hidden="true" />
              已覆盖仓库配置
            </p>
            <p class="mt-1.5 text-[11px] leading-5 text-muted">
              提交 v{{ saveResult.version }} · {{ formatDateTime(saveResult.savedAt) }}
              <template v-if="saveResult.conflictRetried"> · 已自动处理一次 SHA 冲突</template>
            </p>
            <a
              v-if="commitHref"
              :href="commitHref"
              target="_blank"
              rel="noopener noreferrer"
              class="mt-2 inline-flex items-center gap-1 text-[11.5px] font-bold text-teal underline decoration-teal/35 underline-offset-4 hover:decoration-teal"
              data-testid="commit-link"
            >
              查看 commit
              <ArrowUpRight :size="13" :stroke-width="2.2" aria-hidden="true" />
            </a>

            <div
              v-if="saveResult.trigger"
              class="mt-3 rounded-xl border p-3"
              :class="saveResult.trigger.ok
                ? 'border-teal/20 bg-surface/70'
                : 'border-warn/30 bg-warn/[0.08]'"
              data-testid="trigger-result"
            >
              <p class="flex items-start gap-1.5 text-[11.5px] font-bold leading-5" :class="saveResult.trigger.ok ? 'text-ink' : 'text-warn'">
                <CircleCheck v-if="saveResult.trigger.ok" :size="14" :stroke-width="2.2" class="mt-0.5 shrink-0" aria-hidden="true" />
                <CircleAlert v-else :size="14" :stroke-width="2.2" class="mt-0.5 shrink-0" aria-hidden="true" />
                {{ saveResult.trigger.ok ? '抓取工作流已触发' : '配置已保存，但触发抓取失败' }}
              </p>
              <p v-if="!saveResult.trigger.ok" class="mt-1 text-[10.5px] leading-5 text-muted">
                {{ saveResult.trigger.message }}
              </p>
              <a
                :href="actionsHref"
                target="_blank"
                rel="noopener noreferrer"
                class="mt-1.5 inline-flex items-center gap-1 text-[10.5px] font-bold text-teal underline decoration-teal/35 underline-offset-4 hover:decoration-teal"
              >
                {{ saveResult.trigger.ok ? '查看 Actions 运行' : '前往 Actions 手动运行' }}
                <ArrowUpRight :size="12" :stroke-width="2.2" aria-hidden="true" />
              </a>
            </div>
          </div>

          <div class="mt-4 flex items-start justify-between gap-3 rounded-2xl border border-line bg-raised/70 p-3.5">
            <div class="min-w-0">
              <p class="text-xs font-bold text-ink">保存后立即触发抓取</p>
              <p class="mt-1 text-[10.5px] leading-5 text-muted">
                需要额外授予 <strong class="font-semibold text-ink">Actions: Read and write</strong>。缺少时配置仍会保存，失败原因会显示在上方。
              </p>
            </div>
            <ToggleSwitch v-model="triggerOnSave" label="保存后立即触发抓取" :disabled="saving" />
          </div>

          <button
            type="button"
            class="btn-primary mt-3 w-full py-3"
            :disabled="saving || errors.length > 0"
            data-testid="save-config"
            @click="submitSave"
          >
            <LoaderCircle v-if="saving" :size="16" :stroke-width="2.2" class="animate-spin" aria-hidden="true" />
            <Save v-else :size="15" :stroke-width="2.2" aria-hidden="true" />
            {{ saving ? '正在写入 GitHub…' : '保存并覆盖仓库配置' }}
          </button>

          <button
            v-if="dirty"
            type="button"
            class="btn-ghost mt-1.5 w-full text-xs"
            :disabled="saving"
            data-testid="discard-changes"
            @click="emit('discard')"
          >
            <RotateCcw :size="13" :stroke-width="2.1" aria-hidden="true" />
            放弃未保存更改
          </button>

          <div class="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              class="btn-secondary px-3 py-2 text-xs"
              data-testid="export-config"
              @click="downloadJson"
            >
              <Download :size="14" :stroke-width="2.1" aria-hidden="true" />
              {{ downloadState === 'done' ? '已导出' : '导出 scraper.json' }}
            </button>
            <button
              type="button"
              class="btn-secondary px-3 py-2 text-xs"
              data-testid="copy-json"
              @click="copyJson"
            >
              <CopyCheck v-if="copyState === 'copied'" :size="14" :stroke-width="2.1" aria-hidden="true" />
              <Copy v-else :size="14" :stroke-width="2.1" aria-hidden="true" />
              {{ copyState === 'copied' ? '已复制' : copyState === 'failed' ? '复制失败' : '复制 JSON' }}
            </button>
          </div>
          <p class="mt-2 text-center text-[10.5px] leading-5 text-muted">
            离线兜底：导出内容不包含 Token，可手动提交到仓库。
          </p>
        </section>
      </aside>
    </div>
  </main>
</template>

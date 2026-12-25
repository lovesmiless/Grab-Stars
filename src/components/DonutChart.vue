<script setup>
import { computed } from 'vue'
import { useTheme } from '../composables/useTheme'
import { categoryMeta } from '../lib/categories'
import {
  formatCompact,
  formatNumber,
  formatPercent,
  languageColor,
  toFiniteNumber,
} from '../lib/format'
import { buildDonutData } from '../lib/projects'
import EChartBase from './EChartBase.vue'

const props = defineProps({
  projects: {
    type: Array,
    default: () => [],
  },
  dimension: {
    type: String,
    default: 'language',
  },
})

const { isDark } = useTheme()

function keyLabel(key, dimension) {
  if (key === '__other__') return '其他'
  return dimension === 'category' ? categoryMeta(key).label : key
}

function keyColor(key, dimension) {
  if (key === '__other__') return isDark.value ? '#52655f' : '#a3b3ab'
  return dimension === 'category' ? categoryMeta(key).color : languageColor(key)
}

const total = computed(() => props.projects.length)

const rows = computed(() => {
  const grouped = buildDonutData(props.projects, props.dimension, 5)
  return grouped.map((item) => ({
    key: item.key,
    label: keyLabel(item.key, props.dimension),
    value: toFiniteNumber(item.value),
    color: keyColor(item.key, props.dimension),
    percent: total.value ? (item.value / total.value) * 100 : 0,
  }))
})

const ariaLabel = computed(() => {
  const scope = props.dimension === 'category' ? '功能分类' : '编程语言'
  const details = rows.value.map((row) => `${row.label} ${row.value} 个`).join('，')
  return `${scope}占比环形图：共 ${total.value} 个项目${details ? `，${details}` : ''}`
})

const option = computed(() => {
  const surface = isDark.value ? '#0d1816' : '#ffffff'
  return {
    animationDuration: 650,
    animationEasing: 'cubicOut',
    tooltip: {
      trigger: 'item',
      renderMode: 'richText',
      backgroundColor: '#0c1815',
      borderWidth: 0,
      padding: [8, 11],
      textStyle: { color: '#eef6ee', fontSize: 12, fontFamily: 'Manrope Variable' },
      formatter: (params) => `${params.name}  ${params.value} 个  (${params.percent}%)`,
    },
    series: [
      {
        type: 'pie',
        radius: ['64%', '86%'],
        center: ['50%', '50%'],
        startAngle: 100,
        avoidLabelOverlap: true,
        stillShowZeroSum: false,
        itemStyle: {
          borderColor: surface,
          borderWidth: 3,
          borderRadius: 5,
        },
        label: { show: false },
        labelLine: { show: false },
        emphasis: {
          scale: true,
          scaleSize: 5,
          itemStyle: { shadowBlur: 18, shadowColor: 'rgba(0,0,0,0.22)' },
        },
        data: rows.value.map((row) => ({
          name: row.label,
          value: row.value,
          itemStyle: { color: row.color },
        })),
      },
    ],
  }
})
</script>

<template>
  <div class="flex h-full flex-col">
    <div class="relative mx-auto h-[228px] w-full max-w-[280px] shrink-0">
      <EChartBase :option="option" :aria-label="ariaLabel" />
      <div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span class="font-display text-[30px] font-extrabold leading-none tracking-[-0.05em] text-ink">
          {{ formatNumber(total) }}
        </span>
        <span class="eyebrow mt-2 text-[9px]">Projects</span>
      </div>
    </div>

    <ul class="mt-1 grid grid-cols-1 gap-x-5 gap-y-2.5 sm:grid-cols-2" aria-label="占比明细">
      <li v-for="row in rows" :key="row.key" class="flex min-w-0 items-center gap-2">
        <span class="h-2 w-2 shrink-0 rounded-full" :style="{ backgroundColor: row.color }" />
        <span class="min-w-0 flex-1 truncate text-xs font-semibold text-ink" :title="row.label">
          {{ row.label }}
        </span>
        <span class="shrink-0 font-mono text-[10.5px] text-muted" :title="`${row.value} 个 · ${formatCompact(row.value)}`">
          {{ row.value }} · {{ formatPercent(row.percent) }}
        </span>
      </li>
    </ul>
  </div>
</template>

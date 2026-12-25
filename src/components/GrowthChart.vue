<script setup>
import { computed } from 'vue'
import { TrendingUp } from '@lucide/vue'
import { graphic } from 'echarts/core'
import { useTheme } from '../composables/useTheme'
import {
  PERIOD_INFO,
  formatCompact,
  formatNumber,
  normalizePeriod,
  splitRepoName,
} from '../lib/format'
import { topByMetric } from '../lib/projects'
import EChartBase from './EChartBase.vue'

const props = defineProps({
  projects: {
    type: Array,
    default: () => [],
  },
  period: {
    type: String,
    default: 'day',
  },
})

const { isDark } = useTheme()
const periodInfo = computed(() => PERIOD_INFO[normalizePeriod(props.period)])

const leaders = computed(() => (
  topByMetric(props.projects, 'today_stars', 10).filter((project) => Number(project.today_stars) > 0)
))

const ariaLabel = computed(() => {
  if (!leaders.value.length) return 'Star 增长排行榜：暂无数据'
  const details = leaders.value
    .map((project, index) => `第 ${index + 1} 名 ${project.name} 新增 ${formatNumber(project.today_stars)}`)
    .join('，')
  return `${periodInfo.value.window} Star 增长排行榜：${details}`
})

const option = computed(() => {
  const text = isDark.value ? '#edf6ee' : '#0e1715'
  const muted = isDark.value ? '#8fa299' : '#5c6d66'
  const split = isDark.value ? 'rgba(255,255,255,0.075)' : 'rgba(14,23,21,0.075)'
  const track = isDark.value ? 'rgba(255,255,255,0.035)' : 'rgba(14,23,21,0.035)'
  const labels = leaders.value.map((project) => splitRepoName(project.name).repo)

  return {
    animationDuration: 700,
    animationEasing: 'cubicOut',
    grid: { left: 4, right: 52, top: 4, bottom: 2, containLabel: true },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: track } },
      renderMode: 'richText',
      backgroundColor: '#0c1815',
      borderWidth: 0,
      padding: [9, 12],
      textStyle: { color: '#eef6ee', fontSize: 12, fontFamily: 'Manrope Variable' },
      formatter: (params) => {
        const point = Array.isArray(params) ? params[0] : params
        const project = leaders.value[point?.dataIndex]
        if (!project) return ''
        return `${project.name}\n${periodInfo.value.window} 新增  +${formatNumber(project.today_stars)}\nStars  ${formatNumber(project.stars)}  ·  Forks  ${formatNumber(project.forks)}`
      },
    },
    xAxis: {
      type: 'value',
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { lineStyle: { color: split, type: 'dashed' } },
      axisLabel: {
        color: muted,
        fontSize: 10,
        fontFamily: 'JetBrains Mono Variable',
        formatter: (value) => formatCompact(value),
      },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: labels,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: text,
        fontSize: 11.5,
        fontWeight: 650,
        fontFamily: 'Manrope Variable',
        margin: 12,
        width: 112,
        overflow: 'truncate',
      },
    },
    series: [
      {
        type: 'bar',
        barWidth: 11,
        showBackground: true,
        backgroundStyle: { color: track, borderRadius: 8 },
        itemStyle: {
          borderRadius: [0, 8, 8, 0],
          color: new graphic.LinearGradient(0, 0, 1, 0, [
            { offset: 0, color: '#2dd4bf' },
            { offset: 1, color: isDark.value ? '#c8ff5a' : '#86c91a' },
          ]),
        },
        emphasis: { itemStyle: { shadowBlur: 14, shadowColor: 'rgba(45,212,191,0.3)' } },
        label: {
          show: true,
          position: 'right',
          distance: 7,
          color: text,
          fontSize: 10.5,
          fontWeight: 650,
          fontFamily: 'JetBrains Mono Variable',
          formatter: (params) => `+${formatCompact(params.value)}`,
        },
        data: leaders.value.map((project) => Number(project.today_stars) || 0),
      },
    ],
  }
})
</script>

<template>
  <div v-if="!leaders.length" class="flex h-[330px] flex-col items-center justify-center text-center">
    <span class="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-raised text-muted">
      <TrendingUp :size="22" :stroke-width="1.8" aria-hidden="true" />
    </span>
    <p class="font-bold text-ink">暂无新增 Star 数据</p>
    <p class="mt-1 max-w-xs text-xs leading-relaxed text-muted">
      周期新增需要至少一次历史快照作为基线；下一次定时抓取后，这里就会出现增长排行。
    </p>
  </div>
  <div v-else class="h-[338px] w-full">
    <EChartBase :option="option" :aria-label="ariaLabel" />
  </div>
</template>

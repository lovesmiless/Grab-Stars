const compactFormatter = new Intl.NumberFormat('zh-CN', {
  notation: 'compact',
  maximumFractionDigits: 1,
})
const numberFormatter = new Intl.NumberFormat('zh-CN')
const relativeFormatter = new Intl.RelativeTimeFormat('zh-CN', { numeric: 'auto' })
const dateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const dateLongFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  weekday: 'short',
})

export const PERIOD_INFO = {
  day: { short: '今日', label: '今日新增', trend: '日榜', window: '近 24 小时' },
  week: { short: '本周', label: '本周新增', trend: '周榜', window: '近 7 天' },
  month: { short: '本月', label: '本月新增', trend: '月榜', window: '近 30 天' },
}

export function normalizePeriod(period) {
  return Object.prototype.hasOwnProperty.call(PERIOD_INFO, period) ? period : 'day'
}

export function toFiniteNumber(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

export function formatNumber(value) {
  return numberFormatter.format(Math.round(toFiniteNumber(value)))
}

export function formatCompact(value) {
  return compactFormatter.format(toFiniteNumber(value))
}

export function formatPercent(value, digits = 0) {
  const number = toFiniteNumber(value)
  return `${number.toFixed(digits)}%`
}

export function safeDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (value === null || value === undefined || value === '') return null
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export function relativeTime(value, now = Date.now()) {
  const date = safeDate(value)
  if (!date) return '时间未知'
  const diffSeconds = Math.round((date.getTime() - now) / 1000)
  const absolute = Math.abs(diffSeconds)
  if (absolute < 45) return '刚刚'
  if (absolute < 3600) return relativeFormatter.format(Math.round(diffSeconds / 60), 'minute')
  if (absolute < 86400) return relativeFormatter.format(Math.round(diffSeconds / 3600), 'hour')
  if (absolute < 86400 * 30) return relativeFormatter.format(Math.round(diffSeconds / 86400), 'day')
  if (absolute < 86400 * 365) return relativeFormatter.format(Math.round(diffSeconds / (86400 * 30)), 'month')
  return relativeFormatter.format(Math.round(diffSeconds / (86400 * 365)), 'year')
}

export function formatDateTime(value, fallback = '暂无') {
  const date = safeDate(value)
  return date ? dateTimeFormatter.format(date) : fallback
}

/** Parse YYYY-MM-DD as a local calendar day (never shift it through UTC). */
export function parseDateOnly(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''))
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatDateLong(value) {
  const date = parseDateOnly(value)
  return date ? dateLongFormatter.format(date) : '请选择日期'
}

export function formatDateShort(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''))
  return match ? `${match[2]}.${match[3]}` : '--.--'
}

export function formatMonthLabel(month) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(month || ''))
  return match ? `${match[1]} 年 ${Number(match[2])} 月` : String(month || '')
}

export function formatClock(value) {
  const date = safeDate(value)
  if (!date) return ''
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export function splitRepoName(name) {
  const cleaned = String(name || '').replace(/^\/+|\/+$/g, '')
  const parts = cleaned.split('/')
  if (parts.length < 2) return { owner: '', repo: cleaned || 'unknown' }
  return { owner: parts.slice(0, -1).join('/'), repo: parts.at(-1) }
}

export function repoInitial(name) {
  const { owner, repo } = splitRepoName(name)
  return (owner || repo || '?').slice(0, 1).toUpperCase()
}

const AVATAR_HUES = [154, 182, 38, 22, 200, 326, 262, 88]

export function repoAccent(name) {
  const text = String(name || '')
  let hash = 0
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) >>> 0
  }
  const hue = AVATAR_HUES[hash % AVATAR_HUES.length]
  return {
    background: `linear-gradient(140deg, hsl(${hue} 62% 48% / 0.92), hsl(${(hue + 28) % 360} 68% 36% / 0.95))`,
    color: '#f7fff2',
  }
}

const LANGUAGE_COLORS = {
  Python: '#3572A5',
  JavaScript: '#f1e05a',
  TypeScript: '#3178c6',
  Go: '#00ADD8',
  Rust: '#dea584',
  Java: '#b07219',
  'C++': '#f34b7d',
  C: '#a8b9cc',
  'C#': '#178600',
  Shell: '#89e051',
  Dart: '#00B4AB',
  Ruby: '#701516',
  PHP: '#4F5D95',
  Swift: '#F05138',
  Kotlin: '#A97BFF',
  Svelte: '#ff3e00',
  Vue: '#41b883',
  HTML: '#e34c26',
  CSS: '#563d7c',
  Solidity: '#AA6746',
  Clojure: '#db5855',
  'Jupyter Notebook': '#DA5B0B',
  Dockerfile: '#384d54',
  Markdown: '#7d8b86',
  Unknown: '#8ca096',
}

const FALLBACK_LANGUAGE_COLORS = [
  '#2dd4bf', '#60a5fa', '#f472b6', '#fbbf24', '#a78bfa', '#fb923c', '#34d399', '#38bdf8',
]

export function languageColor(language) {
  const name = String(language || 'Unknown')
  if (LANGUAGE_COLORS[name]) return LANGUAGE_COLORS[name]
  let hash = 0
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 33 + name.charCodeAt(index)) >>> 0
  }
  return FALLBACK_LANGUAGE_COLORS[hash % FALLBACK_LANGUAGE_COLORS.length]
}

export function ownerFromUrl(url, fallback = '') {
  try {
    const pathname = new URL(url).pathname.replace(/^\/+/, '')
    return pathname.split('/')[0] || fallback
  } catch {
    return fallback
  }
}

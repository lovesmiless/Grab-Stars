import { toFiniteNumber } from './format'
import { CATEGORY_LABELS } from './categories'

function asArray(value) {
  return Array.isArray(value) ? value : []
}

export function projectSearchText(project, categoryLabels = CATEGORY_LABELS) {
  const tags = asArray(project?.tags).join(' ')
  const category = categoryLabels[project?.category] || project?.category || ''
  return [project?.name, project?.description, project?.language, category, tags]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function metric(project, sort) {
  if (sort === 'today_stars') return toFiniteNumber(project?.today_stars)
  if (sort === 'forks') return toFiniteNumber(project?.forks)
  return toFiniteNumber(project?.stars)
}

export function compareProjects(left, right, sort = 'stars') {
  const delta = metric(right, sort) - metric(left, sort)
  if (delta !== 0) return delta
  const stars = toFiniteNumber(right?.stars) - toFiniteNumber(left?.stars)
  if (stars !== 0) return stars
  return String(left?.name || '').localeCompare(String(right?.name || ''), 'en')
}

/**
 * Pure list-filter helper. Query words are ANDed and matched against name,
 * description, language, category label and tags.
 */
export function filterAndSortProjects(projects, filters = {}) {
  const queryTokens = String(filters.query || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  const language = filters.language && filters.language !== 'all'
    ? String(filters.language).toLowerCase()
    : ''
  const category = filters.category && filters.category !== 'all' ? String(filters.category) : ''
  const sort = ['stars', 'today_stars', 'forks'].includes(filters.sort) ? filters.sort : 'stars'
  const categoryLabels = filters.categoryLabels || CATEGORY_LABELS

  return asArray(projects)
    .filter((project) => {
      if (language && String(project?.language || 'Unknown').toLowerCase() !== language) return false
      if (category && project?.category !== category) return false
      if (queryTokens.length) {
        const haystack = projectSearchText(project, categoryLabels)
        if (!queryTokens.every((token) => haystack.includes(token))) return false
      }
      return true
    })
    .slice()
    .sort((left, right) => compareProjects(left, right, sort))
}

export function languageOptions(projects) {
  const counts = new Map()
  for (const project of asArray(projects)) {
    const language = String(project?.language || 'Unknown')
    counts.set(language, (counts.get(language) || 0) + 1)
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, label: value, count }))
    .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label, 'en'))
}

export function categoryOptions(projects) {
  const counts = new Map()
  for (const project of asArray(projects)) {
    const id = String(project?.category || '')
    if (id) counts.set(id, (counts.get(id) || 0) + 1)
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, label: CATEGORY_LABELS[value] || value, count }))
    .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label, 'zh-CN'))
}

export function groupBy(items, keySelector) {
  const result = new Map()
  for (const item of asArray(items)) {
    const key = keySelector(item)
    if (!result.has(key)) result.set(key, [])
    result.get(key).push(item)
  }
  return result
}

export function sumMetric(projects, field) {
  return asArray(projects).reduce((total, project) => total + toFiniteNumber(project?.[field]), 0)
}

export function topByMetric(projects, field, limit = 10) {
  return asArray(projects)
    .slice()
    .sort((left, right) => metric(right, field) - metric(left, field) || compareProjects(left, right, 'stars'))
    .slice(0, limit)
}

export function buildDonutData(projects, dimension = 'language', limit = 5) {
  const counts = new Map()
  for (const project of asArray(projects)) {
    const rawKey = dimension === 'category' ? project?.category || 'unknown' : project?.language || 'Unknown'
    const key = String(rawKey)
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  const sorted = [...counts.entries()].sort(
    (left, right) => right[1] - left[1] || left[0].localeCompare(right[0], 'en'),
  )
  const visible = sorted.slice(0, limit)
  const rest = sorted.slice(limit)
  const result = visible.map(([key, value]) => ({ key, value }))
  if (rest.length) result.push({ key: '__other__', value: rest.reduce((sum, item) => sum + item[1], 0) })
  return result
}

export function topLanguage(projects) {
  const options = languageOptions(projects)
  return options[0] || null
}

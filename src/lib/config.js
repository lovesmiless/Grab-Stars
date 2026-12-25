import bundledConfig from '../config/defaults.json'
import { PRESET_BY_ID, PRESETS } from '../config/presets'
import { CATEGORY_IDS } from './categories'
import { PERIOD_INFO, formatNumber, normalizePeriod } from './format'

export const BUNDLED_CONFIG = bundledConfig
export const DRAFT_PREFIX = 'grabstars:draft:v1:'

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function deepClone(value) {
  return JSON.parse(JSON.stringify(value))
}

function mergeKnown(defaultValue, override) {
  if (isPlainObject(defaultValue)) {
    const result = deepClone(defaultValue)
    if (!isPlainObject(override)) return result
    for (const key of Object.keys(defaultValue)) {
      if (Object.prototype.hasOwnProperty.call(override, key)) {
        result[key] = mergeKnown(defaultValue[key], override[key])
      }
    }
    return result
  }
  if (Array.isArray(defaultValue)) return Array.isArray(override) ? deepClone(override) : deepClone(defaultValue)
  return override === undefined || override === null ? deepClone(defaultValue) : deepClone(override)
}

/**
 * Fill missing settings from the bundled schema and always emit all 18
 * category preferences in canonical order. Unknown keys (including a stray
 * token) are discarded and never written to drafts or repository files.
 */
export function normalizeConfig(raw) {
  const source = isPlainObject(raw) ? raw : {}
  const merged = mergeKnown(BUNDLED_CONFIG, source)
  const rawPreferences = Array.isArray(source.fetch?.categories) ? source.fetch.categories : []
  const preferences = new Map(
    rawPreferences
      .filter((item) => isPlainObject(item) && typeof item.id === 'string')
      .map((item) => [item.id, item]),
  )
  merged.fetch.categories = CATEGORY_IDS.map((id) => {
    const preference = preferences.get(id) || {}
    return {
      id,
      enabled: preference.enabled === undefined ? true : preference.enabled,
      weight: preference.weight === undefined ? 1 : preference.weight,
    }
  })
  return merged
}

const INTEGER_FIELDS = [
  ['global_limit', 1, 500, '全局条数上限'],
  ['per_language_limit', 1, 500, '每语言配额'],
  ['per_category_limit', 1, 500, '每分类配额'],
  ['max_candidates', 1, 1000, '候选池上限'],
  ['max_pages', 1, 10, '最大搜索页数'],
  ['created_within_days', 0, 3650, '创建时间窗口'],
  ['pushed_within_days', 0, 3650, '活跃时间窗口'],
]

export function validateConfig(config) {
  const errors = []
  if (!isPlainObject(config) || !isPlainObject(config.fetch) || !isPlainObject(config.storage)) {
    return ['配置结构无效']
  }
  const { fetch, storage, meta } = config

  if (config.schema_version !== 1) errors.push('schema_version 必须为 1')
  if (!Number.isInteger(config.config_version) || config.config_version < 1) {
    errors.push('config_version 必须为不小于 1 的整数')
  }
  if (meta !== undefined && !isPlainObject(meta)) errors.push('meta 必须为对象')
  if (!['stars', 'trending_stars'].includes(fetch.rank_by)) {
    errors.push('排序基准只能是 Stars 总量或周期新增 Star')
  }
  if (!Object.prototype.hasOwnProperty.call(PERIOD_INFO, fetch.trending_period)) {
    errors.push('新增 Star 口径只能是 day、week 或 month')
  }

  for (const [key, minimum, maximum, label] of INTEGER_FIELDS) {
    const value = fetch[key]
    if (!Number.isInteger(value) || value < minimum || value > maximum) {
      errors.push(`${label}必须是 ${minimum}–${maximum} 的整数`)
    }
  }
  for (const key of [
    'include_forks', 'include_archived', 'include_awesome', 'include_templates', 'require_description',
  ]) {
    if (typeof fetch[key] !== 'boolean') errors.push(`选项 ${key} 必须为布尔值`)
  }
  for (const [key, label] of [
    ['min_stars', '最低 Star 数'],
    ['min_forks', '最低 Fork 数'],
    ['min_today_stars', '最低新增 Star 数'],
  ]) {
    if (!Number.isInteger(fetch[key]) || fetch[key] < 0) errors.push(`${label}必须是非负整数`)
  }
  if (!['all', 'whitelist', 'blacklist'].includes(fetch.language_mode)) {
    errors.push('语言策略无效')
  }
  if (
    !Array.isArray(fetch.languages) ||
    !fetch.languages.every((item) => typeof item === 'string' && item.trim())
  ) {
    errors.push('语言列表格式无效')
  } else if (fetch.language_mode === 'whitelist' && fetch.languages.length === 0) {
    errors.push('白名单模式至少需要选择一种语言')
  }

  if (!Array.isArray(fetch.categories)) {
    errors.push('分类配置必须为数组')
  } else {
    const seen = new Set()
    let enabledCount = 0
    for (const pref of fetch.categories) {
      if (!isPlainObject(pref) || !CATEGORY_IDS.includes(pref.id)) {
        errors.push(`未知分类：${pref?.id ?? '空'}`)
        continue
      }
      if (seen.has(pref.id)) errors.push(`分类重复：${pref.id}`)
      seen.add(pref.id)
      if (typeof pref.enabled !== 'boolean') errors.push(`分类 ${pref.id} 的启用状态无效`)
      else if (pref.enabled) enabledCount += 1
      if (
        typeof pref.weight !== 'number' ||
        !Number.isFinite(pref.weight) ||
        pref.weight < 0.1 ||
        pref.weight > 100
      ) {
        errors.push(`分类 ${pref.id} 的权重必须在 0.1–100 之间`)
      }
    }
    if (enabledCount === 0) errors.push('至少启用一个功能分类')
    if (CATEGORY_IDS.some((id) => !seen.has(id))) errors.push('分类配置不完整，请重新载入配置')
  }

  const keywordFields = [
    ['keyword_blocklist', '关键词黑名单'],
    ['keyword_blocklist_regex', '正则黑名单'],
    ['keyword_allowlist', '必含关键词'],
    ['keyword_boost', '加分关键词'],
  ]
  for (const [key, label] of keywordFields) {
    if (!Array.isArray(fetch[key]) || !fetch[key].every((item) => typeof item === 'string')) {
      errors.push(`${label}必须为字符串列表`)
    }
  }
  if (Array.isArray(fetch.keyword_blocklist_regex)) {
    fetch.keyword_blocklist_regex.forEach((pattern, index) => {
      try {
        // JavaScript-compatible patterns are also valid Python patterns for
        // the common subset documented in the README.
        new RegExp(pattern, 'i')
      } catch (error) {
        errors.push(`正则黑名单第 ${index + 1} 条无效：${error.message}`)
      }
    })
  }
  const boostWeight = fetch.keyword_boost_weight
  if (typeof boostWeight !== 'number' || !Number.isFinite(boostWeight) || boostWeight < 0 || boostWeight > 100) {
    errors.push('关键词加分系数必须在 0–100 之间')
  }

  const threshold = storage.shard_threshold_mb
  if (typeof threshold !== 'number' || !Number.isFinite(threshold) || threshold <= 0 || threshold > 90) {
    errors.push('分片阈值必须大于 0 且不超过 90 MB')
  }
  const retention = storage.retention_months
  if (!Number.isInteger(retention) || retention < 0 || retention > 120) {
    errors.push('在线保留月数必须是 0–120 的整数（0 表示不清理）')
  }
  return errors
}

export function buildPresetConfig(presetId, baseConfig = BUNDLED_CONFIG) {
  const preset = PRESET_BY_ID[presetId]
  if (!preset) throw new Error(`未知模板：${presetId}`)
  const next = normalizeConfig({ fetch: deepClone(preset.fetch), storage: deepClone(preset.storage) })
  next.config_version = Number.isInteger(baseConfig?.config_version) ? baseConfig.config_version : 1
  next.meta = {
    ...next.meta,
    name: preset.name,
  }
  if (baseConfig?.meta?.updated_at) next.meta.updated_at = baseConfig.meta.updated_at
  return next
}

export function detectPresetName(config) {
  const normalized = normalizeConfig(config)
  const fingerprint = JSON.stringify({ fetch: normalized.fetch, storage: normalized.storage })
  const match = PRESETS.find((preset) => {
    const candidate = buildPresetConfig(preset.id)
    return JSON.stringify({ fetch: candidate.fetch, storage: candidate.storage }) === fingerprint
  })
  return match ? match.name : '自定义配置'
}

/** Build the document that will be committed over config/scraper.json. */
export function prepareOutgoingConfig(config, remoteVersion, nowIso = new Date().toISOString()) {
  const next = normalizeConfig(config)
  const version = Number.isInteger(remoteVersion) && remoteVersion > 0
    ? remoteVersion
    : Number.isInteger(next.config_version) && next.config_version > 0
      ? next.config_version
      : 0
  next.config_version = version + 1
  next.meta.name = detectPresetName(next)
  next.meta.updated_at = nowIso
  return next
}

export function configToJson(config) {
  return `${JSON.stringify(normalizeConfig(config), null, 2)}\n`
}

export function summarizeConfig(config) {
  const normalized = normalizeConfig(config)
  const fetch = normalized.fetch
  const storage = normalized.storage
  const period = PERIOD_INFO[normalizePeriod(fetch.trending_period)]
  const enabledCategories = fetch.categories.filter((item) => item.enabled)
  const weightedCount = enabledCategories.filter((item) => item.weight !== 1).length
  const modeLabel = fetch.language_mode === 'all'
    ? '不限语言'
    : fetch.language_mode === 'whitelist'
      ? `仅白名单 · ${fetch.languages.length} 种`
      : `排除黑名单 · ${fetch.languages.length} 种`
  const windowParts = []
  if (fetch.created_within_days > 0) windowParts.push(`创建 ≤ ${fetch.created_within_days} 天`)
  if (fetch.pushed_within_days > 0) windowParts.push(`活跃 ≤ ${fetch.pushed_within_days} 天`)
  if (!windowParts.length) windowParts.push('创建与活跃时间均不限')

  const includedShapes = []
  const excludedShapes = []
  for (const [key, label] of [
    ['include_forks', 'Fork'],
    ['include_archived', '归档'],
    ['include_awesome', 'Awesome/书单'],
    ['include_templates', '模板'],
  ]) {
    if (fetch[key]) includedShapes.push(label)
    else excludedShapes.push(label)
  }
  const shapeValue = includedShapes.length ? `额外包含 ${includedShapes.join('、')}` : '排除 Fork、归档、书单与模板'
  const shapeHint = includedShapes.length
    ? excludedShapes.length ? `仍排除：${excludedShapes.join('、')}` : '四类形态全部保留'
    : '当前四类形态均不抓取'

  const keywordCount = fetch.keyword_blocklist.length + fetch.keyword_blocklist_regex.length
  const regexCount = fetch.keyword_blocklist_regex.length

  return [
    {
      key: 'ranking',
      label: '排序与新增口径',
      value: fetch.rank_by === 'stars' ? 'Stars 总量优先' : `${period.trend}新增优先`,
      hint: `新增 Star 按${period.window}统计 · 得分 = ${fetch.rank_by === 'stars' ? 'Stars' : '新增 Star'} × 分类权重 × 加分系数`,
    },
    {
      key: 'quota',
      label: '抓取规模',
      value: `每轮最多 ${formatNumber(fetch.global_limit)} 个项目`,
      hint: `每语言 ≤ ${fetch.per_language_limit} · 每分类 ≤ ${fetch.per_category_limit} · 候选池 ${formatNumber(fetch.max_candidates)}`,
    },
    {
      key: 'window',
      label: '时间窗口',
      value: windowParts.join(' · '),
      hint: fetch.created_within_days || fetch.pushed_within_days ? '0 天表示该项不限' : '适用于全部候选仓库',
    },
    {
      key: 'languages',
      label: '语言范围',
      value: modeLabel,
      hint: fetch.language_mode === 'all' ? '不按编程语言预先过滤' : fetch.languages.slice(0, 4).join('、') + (fetch.languages.length > 4 ? ' 等' : ''),
    },
    {
      key: 'categories',
      label: '功能分类',
      value: `启用 ${enabledCategories.length} / ${CATEGORY_IDS.length} 个领域`,
      hint: weightedCount ? `${weightedCount} 个启用分类调整了权重` : '所有启用分类权重均为 1.0',
    },
    {
      key: 'shapes',
      label: '仓库形态',
      value: shapeValue,
      hint: shapeHint,
    },
    {
      key: 'quality',
      label: '质量门槛',
      value: `★ ≥ ${formatNumber(fetch.min_stars)} · Fork ≥ ${formatNumber(fetch.min_forks)} · 新增 ≥ ${formatNumber(fetch.min_today_stars)}`,
      hint: `Description ${fetch.require_description ? '必填' : '可选'} · 最低新增按${period.window}`,
    },
    {
      key: 'keywords',
      label: '关键词去噪',
      value: `黑名单 ${keywordCount} 条${regexCount ? `（含 ${regexCount} 条正则）` : ''}`,
      hint: `必含 ${fetch.keyword_allowlist.length} 个 · 加分 ${fetch.keyword_boost.length} 个${fetch.keyword_boost_weight > 0 ? `，每命中 +${fetch.keyword_boost_weight}%` : ''}`,
    },
    {
      key: 'storage',
      label: '分片与保留',
      value: `${storage.shard_threshold_mb} MB / 分片`,
      hint: storage.retention_months === 0
        ? '在线保留全部月份（上限 1 GB）'
        : `在线保留最近 ${storage.retention_months} 个月`,
    },
  ]
}

export function draftKey(owner, repo, branch) {
  return `${DRAFT_PREFIX}${owner}/${repo}@${branch}`
}

function safeStorage(storage) {
  try {
    return storage || globalThis.localStorage || null
  } catch {
    return null
  }
}

export function readDraft(owner, repo, branch, storage = null) {
  const store = safeStorage(storage)
  if (!store) return null
  try {
    const raw = store.getItem(draftKey(owner, repo, branch))
    if (!raw) return null
    const payload = JSON.parse(raw)
    if (!isPlainObject(payload) || !isPlainObject(payload.config)) return null
    if (payload.config.schema_version !== BUNDLED_CONFIG.schema_version) return null
    return {
      config: normalizeConfig(payload.config),
      savedAt: typeof payload.savedAt === 'string' ? payload.savedAt : null,
    }
  } catch {
    return null
  }
}

export function writeDraft(owner, repo, branch, config, savedAt = new Date().toISOString(), storage = null) {
  const store = safeStorage(storage)
  if (!store) return null
  try {
    const payload = { config: normalizeConfig(config), savedAt }
    store.setItem(draftKey(owner, repo, branch), JSON.stringify(payload))
    return payload
  } catch {
    return null
  }
}

export function clearDraft(owner, repo, branch, storage = null) {
  const store = safeStorage(storage)
  if (!store) return
  try {
    store.removeItem(draftKey(owner, repo, branch))
  } catch {
    /* Storage can be disabled; drafts are best-effort. */
  }
}

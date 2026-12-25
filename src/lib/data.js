import { normalizePeriod, toFiniteNumber } from './format'

const MANIFEST_FILE = 'data/manifest.json'
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DATA_FILE_RE = /^data\/(\d{4})-(0[1-9]|1[0-2])(?:_part([1-9]\d*))?\.json$/

export class DataError extends Error {
  constructor(message, { url = '', status = null, cause = null } = {}) {
    super(message, cause ? { cause } : undefined)
    this.name = 'DataError'
    this.url = url
    this.status = status
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function joinBase(base, path) {
  const prefix = String(base || './').endsWith('/') ? String(base || './') : `${base}/`
  return `${prefix}${path}`
}

function compareDayProjects(left, right) {
  return (
    toFiniteNumber(right?.stars) - toFiniteNumber(left?.stars) ||
    toFiniteNumber(right?.today_stars) - toFiniteNumber(left?.today_stars) ||
    String(left?.name || '').localeCompare(String(right?.name || ''), 'en')
  )
}

function dedupeByUrl(records) {
  const byUrl = new Map()
  const order = []
  for (const record of records) {
    if (!isPlainObject(record)) continue
    const key = String(record.url || `__invalid_${order.length}`)
    if (!byUrl.has(key)) {
      byUrl.set(key, record)
      order.push(key)
      continue
    }
    const previous = byUrl.get(key)
    if (String(record.updated_at || '') >= String(previous.updated_at || '')) byUrl.set(key, record)
  }
  return order.map((key) => byUrl.get(key))
}

/** Validate and normalise the lightweight global index. */
export function validateManifest(raw) {
  if (!isPlainObject(raw)) throw new DataError('manifest.json 格式无效：顶层必须是对象')
  if (!isPlainObject(raw.months)) throw new DataError('manifest.json 缺少 months 映射')

  const monthKeys = Array.isArray(raw.available_months)
    ? raw.available_months
    : Object.keys(raw.months)
  const sortedMonths = [...new Set(monthKeys.filter((month) => MONTH_RE.test(String(month))))].sort().reverse()
  const months = {}
  for (const month of sortedMonths) {
    const info = raw.months[month]
    if (!isPlainObject(info)) throw new DataError(`manifest.json 中月份 ${month} 的元数据无效`)
    const files = Array.isArray(info.files) ? info.files : []
    if (!files.length) throw new DataError(`月份 ${month} 没有可用分片文件`)
    for (const file of files) {
      const match = DATA_FILE_RE.exec(String(file))
      if (!match || `${match[1]}-${match[2]}` !== month) {
        throw new DataError(`月份 ${month} 包含无效的数据文件路径：${file}`)
      }
    }
    const dates = [...new Set(
      (Array.isArray(info.dates) ? info.dates : [])
        .filter((date) => DATE_RE.test(String(date)) && String(date).startsWith(`${month}-`)),
    )].sort()
    months[month] = {
      ...info,
      files: [...new Set(files)],
      dates,
      project_count: Math.max(0, toFiniteNumber(info.project_count)),
      size_bytes: Math.max(0, toFiniteNumber(info.size_bytes)),
    }
  }

  const availableDates = [...new Set(
    (Array.isArray(raw.available_dates)
      ? raw.available_dates
      : sortedMonths.flatMap((month) => months[month].dates)
    ).filter((date) => DATE_RE.test(String(date)) && Boolean(months[String(date).slice(0, 7)])),
  )].sort()

  const latest = isPlainObject(raw.latest)
    ? {
        ...raw.latest,
        date: raw.latest.date || availableDates.at(-1) || null,
        count: Math.max(0, toFiniteNumber(raw.latest.count)),
        today_stars: Math.max(0, toFiniteNumber(raw.latest.today_stars)),
      }
    : availableDates.length
      ? {
          date: availableDates.at(-1),
          month: availableDates.at(-1).slice(0, 7),
          count: null,
          today_stars: null,
          top_language: null,
          last_updated: raw.updated_at || null,
        }
      : null

  const ranking = isPlainObject(raw.ranking) ? raw.ranking : {}
  return {
    ...raw,
    available_months: sortedMonths,
    months,
    available_dates: availableDates,
    latest,
    demo: raw.demo === true,
    ranking: {
      rank_by: ranking.rank_by === 'trending_stars' ? 'trending_stars' : 'stars',
      trending_period: normalizePeriod(ranking.trending_period),
    },
  }
}

/** Validate one shard and return the payload unchanged. */
export function validateShard(raw, month, fileLabel = '数据分片') {
  if (!isPlainObject(raw) || !isPlainObject(raw.days)) {
    throw new DataError(`${fileLabel} 格式无效：缺少 days 对象`)
  }
  if (raw.month && raw.month !== month) {
    throw new DataError(`${fileLabel} 的月份与 manifest 不一致`)
  }
  for (const [day, records] of Object.entries(raw.days)) {
    if (!DATE_RE.test(day) || !day.startsWith(`${month}-`)) {
      throw new DataError(`${fileLabel} 含有无效日期：${day}`)
    }
    if (!Array.isArray(records)) throw new DataError(`${fileLabel} 的 ${day} 不是数组`)
  }
  return raw
}

/** Concatenate shard parts for one month, dedupe by URL, and sort each day. */
export function mergeMonthShards(shards) {
  const collected = new Map()
  for (const shard of shards) {
    if (!isPlainObject(shard) || !isPlainObject(shard.days)) continue
    for (const [day, records] of Object.entries(shard.days)) {
      if (!Array.isArray(records)) continue
      if (!collected.has(day)) collected.set(day, [])
      collected.get(day).push(...records)
    }
  }
  const days = {}
  for (const day of [...collected.keys()].sort()) {
    days[day] = dedupeByUrl(collected.get(day)).sort(compareDayProjects)
  }
  return days
}

/**
 * Data access with month-level lazy loading and an in-memory cache.
 * Only manifest.json is requested at first; month shards are fetched on demand.
 */
export class DatasetClient {
  constructor({ fetchImpl = globalThis.fetch, base = './' } = {}) {
    if (typeof fetchImpl !== 'function') throw new DataError('当前环境不支持 fetch')
    this.fetchImpl = fetchImpl
    this.base = base
    this.manifest = null
    this.cache = new Map()
    this.inflight = new Map()
    this.version = 0
    this._manifestPromise = null
  }

  async _fetchJson(url, label) {
    let response
    try {
      // Native window.fetch throws "Illegal invocation" when called with the
      // DatasetClient instance as `this`; call it with the global receiver.
      response = await this.fetchImpl.call(globalThis, url, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      })
    } catch (cause) {
      throw new DataError(`无法读取${label}：网络请求失败`, { url, cause })
    }
    if (!response || !response.ok) {
      const status = response?.status ?? null
      const reason = status === 404 ? '文件不存在（404）' : `请求失败（${status ?? '无状态码'}）`
      throw new DataError(`无法读取${label}：${reason}`, { url, status })
    }
    try {
      return await response.json()
    } catch (cause) {
      throw new DataError(`无法解析${label}：不是有效的 JSON`, { url, cause })
    }
  }

  _dataUrl(file) {
    return joinBase(this.base, file)
  }

  async loadManifest({ force = false } = {}) {
    if (!force && this._manifestPromise) return this._manifestPromise
    this._manifestPromise = (async () => {
      const url = joinBase(this.base, MANIFEST_FILE)
      const raw = await this._fetchJson(url, '全局索引')
      this.manifest = validateManifest(raw)
      return this.manifest
    })()
    try {
      return await this._manifestPromise
    } catch (error) {
      this._manifestPromise = null
      throw error
    }
  }

  async loadMonth(month) {
    if (!this.manifest) await this.loadManifest()
    if (this.cache.has(month)) return this.cache.get(month)
    if (this.inflight.has(month)) return this.inflight.get(month)
    const info = this.manifest.months[month]
    if (!info) throw new DataError(`manifest 中没有 ${month} 的数据映射`)

    const task = Promise.all(
      info.files.map(async (file) => {
        const raw = await this._fetchJson(this._dataUrl(file), `月度数据 ${file}`)
        return validateShard(raw, month, file)
      }),
    )
      .then((shards) => {
        const days = mergeMonthShards(shards)
        this.cache.set(month, days)
        this.version += 1
        return days
      })
      .finally(() => {
        this.inflight.delete(month)
      })
    this.inflight.set(month, task)
    return task
  }

  async ensureDate(date) {
    if (!this.manifest) await this.loadManifest()
    if (!DATE_RE.test(String(date))) throw new DataError(`日期格式无效：${date}`)
    if (!this.manifest.available_dates.includes(date)) {
      throw new DataError(`日期 ${date} 不在可用数据范围内`)
    }
    const days = await this.loadMonth(date.slice(0, 7))
    return days[date] || []
  }

  peekMonth(month) {
    return this.cache.get(month) || null
  }

  peekDate(date) {
    const days = this.cache.get(String(date).slice(0, 7))
    return days ? days[date] || [] : null
  }
}

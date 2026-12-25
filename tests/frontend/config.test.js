import { describe, expect, it } from 'vitest'
import bundled from '../../src/config/defaults.json'
import categories from '../../config/categories.json'
import {
  BUNDLED_CONFIG,
  buildPresetConfig,
  clearDraft,
  configToJson,
  detectPresetName,
  draftKey,
  normalizeConfig,
  prepareOutgoingConfig,
  readDraft,
  summarizeConfig,
  validateConfig,
  writeDraft,
} from '../../src/lib/config'
import { PRESETS } from '../../src/config/presets'

class MemoryStorage {
  constructor() {
    this.map = new Map()
  }

  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null
  }

  setItem(key, value) {
    this.map.set(key, String(value))
  }

  removeItem(key) {
    this.map.delete(key)
  }
}

describe('config normalisation and validation', () => {
  it('uses the JSON config as bundled defaults with all 18 categories', () => {
    expect(BUNDLED_CONFIG).toEqual(bundled)
    expect(categories).toHaveLength(18)
    const config = normalizeConfig(bundled)
    expect(config.fetch.rank_by).toBe('stars')
    expect(config.fetch.categories).toHaveLength(18)
    expect(validateConfig(config)).toEqual([])
  })

  it('fills missing values, orders category prefs and drops unknown/token fields', () => {
    const config = normalizeConfig({
      token: 'must-not-survive',
      fetch: {
        global_limit: 20,
        unknown_flag: true,
        categories: [
          { id: 'llm_agent', enabled: true, weight: 3.5 },
          { id: 'unknown', enabled: false, weight: 8 },
        ],
      },
      extra: 'drop me',
    })
    expect(config.token).toBeUndefined()
    expect(config.extra).toBeUndefined()
    expect(config.fetch.unknown_flag).toBeUndefined()
    expect(config.fetch.global_limit).toBe(20)
    expect(config.fetch.per_language_limit).toBe(15)
    expect(config.fetch.categories.map((item) => item.id)).toEqual(categories.map((item) => item.id))
    expect(config.fetch.categories.find((item) => item.id === 'llm_agent').weight).toBe(3.5)
    expect(config.fetch.categories.find((item) => item.id === 'frontend_framework')).toMatchObject({ enabled: true, weight: 1 })
  })

  it('reports invalid values, empty categories and regex syntax', () => {
    const config = normalizeConfig(bundled)
    config.fetch.global_limit = 0
    config.fetch.language_mode = 'whitelist'
    config.fetch.languages = []
    config.fetch.keyword_blocklist_regex = ['(']
    for (const pref of config.fetch.categories) pref.enabled = false
    config.storage.shard_threshold_mb = 200
    const errors = validateConfig(config)
    expect(errors.some((message) => message.includes('全局条数上限'))).toBe(true)
    expect(errors.some((message) => message.includes('白名单'))).toBe(true)
    expect(errors.some((message) => message.includes('正则'))).toBe(true)
    expect(errors.some((message) => message.includes('至少启用一个'))).toBe(true)
    expect(errors.some((message) => message.includes('分片阈值'))).toBe(true)
  })

  it('rejects non-numeric and non-integer limits', () => {
    const config = normalizeConfig(bundled)
    config.fetch.global_limit = '50'
    config.fetch.min_stars = 1.5
    config.fetch.per_category_limit = null
    const errors = validateConfig(config)
    expect(errors.filter((message) => message.includes('整数')).length).toBeGreaterThanOrEqual(3)
  })
})

describe('presets, ranking metadata and summaries', () => {
  it('builds three distinct valid presets', () => {
    const fingerprints = new Set()
    for (const preset of PRESETS) {
      const config = buildPresetConfig(preset.id)
      expect(validateConfig(config)).toEqual([])
      expect(detectPresetName(config)).toBe(preset.name)
      fingerprints.add(JSON.stringify({ fetch: config.fetch, storage: config.storage }))
    }
    expect(PRESETS.map((preset) => preset.id)).toEqual(['fullstack', 'ai', 'strict'])
    expect(fingerprints.size).toBe(3)
    const ai = buildPresetConfig('ai')
    expect(ai.fetch.rank_by).toBe('trending_stars')
    expect(ai.fetch.trending_period).toBe('week')
    expect(ai.fetch.categories.filter((item) => item.enabled).map((item) => item.id)).toEqual([
      'llm_agent', 'rag_vector', 'multimodal_diffusion', 'inference_mlops',
    ])
    expect(detectPresetName(normalizeConfig(bundled))).toBe('全栈开发者默认')
  })

  it('prepares an outgoing config with a bumped version and custom preset name', () => {
    const next = prepareOutgoingConfig(
      { ...normalizeConfig(bundled), token: 'drop', fetch: { ...normalizeConfig(bundled).fetch, global_limit: 30 } },
      4,
      '2026-12-25T12:00:00Z',
    )
    expect(next.config_version).toBe(5)
    expect(next.meta.updated_at).toBe('2026-12-25T12:00:00Z')
    expect(next.meta.name).toBe('自定义配置')
    expect(next.token).toBeUndefined()
    expect(validateConfig(next)).toEqual([])
    expect(JSON.parse(configToJson(next)).meta.name).toBe('自定义配置')
  })

  it('summarises the active rules including periods, quotas and storage', () => {
    const ai = buildPresetConfig('ai')
    const rows = summarizeConfig(ai)
    const byKey = Object.fromEntries(rows.map((row) => [row.key, row]))
    expect(byKey.ranking.value).toContain('周榜')
    expect(byKey.ranking.hint).toContain('近 7 天')
    expect(byKey.quota.value).toContain('30')
    expect(byKey.categories.value).toContain('4 / 18')
    expect(byKey.storage.value).toContain('5 MB')
    expect(byKey.keywords.hint).toContain('12%')
  })
})

describe('non-sensitive draft persistence', () => {
  it('stores and restores normalised config only', () => {
    const storage = new MemoryStorage()
    const config = normalizeConfig(bundled)
    config.fetch.global_limit = 30
    const saved = writeDraft('me', 'repo', 'main', { ...config, token: 'hidden' }, '2026-12-25T12:00:00Z', storage)
    expect(saved.config.token).toBeUndefined()
    expect(readDraft('me', 'repo', 'main', storage)).toMatchObject({
      config: { fetch: { global_limit: 30 } },
      savedAt: '2026-12-25T12:00:00Z',
    })
    const raw = storage.getItem(draftKey('me', 'repo', 'main'))
    expect(raw).not.toContain('hidden')
    expect(raw).not.toContain('token')
    expect(readDraft('me', 'other', 'main', storage)).toBeNull()
    clearDraft('me', 'repo', 'main', storage)
    expect(readDraft('me', 'repo', 'main', storage)).toBeNull()
  })

  it('ignores malformed drafts and storage failures', () => {
    const storage = new MemoryStorage()
    storage.setItem(draftKey('me', 'repo', 'main'), '{broken')
    expect(readDraft('me', 'repo', 'main', storage)).toBeNull()
    storage.setItem(draftKey('me', 'repo', 'main'), JSON.stringify({ config: { schema_version: 99 } }))
    expect(readDraft('me', 'repo', 'main', storage)).toBeNull()
    const brokenStorage = {
      getItem() { throw new Error('blocked') },
      setItem() { throw new Error('blocked') },
      removeItem() { throw new Error('blocked') },
    }
    expect(readDraft('a', 'b', 'main', brokenStorage)).toBeNull()
    expect(writeDraft('a', 'b', 'main', normalizeConfig(bundled), undefined, brokenStorage)).toBeNull()
    expect(() => clearDraft('a', 'b', 'main', brokenStorage)).not.toThrow()
  })
})

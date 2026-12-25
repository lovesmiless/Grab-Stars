import { describe, expect, it } from 'vitest'
import {
  DataError,
  DatasetClient,
  mergeMonthShards,
  validateManifest,
  validateShard,
} from '../../src/lib/data'

function manifestFixture() {
  return {
    schema_version: 1,
    updated_at: '2026-12-25T12:00:00Z',
    config_version: 3,
    available_months: ['2026-12', '2026-11'],
    available_dates: ['2026-11-25', '2026-12-24', '2026-12-25'],
    months: {
      '2026-12': {
        files: ['data/2026-12.json'],
        dates: ['2026-12-24', '2026-12-25'],
        project_count: 3,
        size_bytes: 800,
      },
      '2026-11': {
        files: ['data/2026-11.json'],
        dates: ['2026-11-25'],
        project_count: 1,
        size_bytes: 400,
      },
    },
    latest: {
      date: '2026-12-25',
      month: '2026-12',
      count: 2,
      today_stars: 140,
      top_language: 'Rust',
      last_updated: '2026-12-25T12:00:00Z',
    },
    ranking: { rank_by: 'trending_stars', trending_period: 'week' },
    demo: false,
  }
}

function shard(month, days, part = 1, parts = 1) {
  return { version: 1, month, part, parts, updated_at: '2026-12-25T12:00:00Z', days }
}

const project = (name, url, day, stars = 100, updatedAt = '2026-12-25T12:00:00Z') => ({
  name, url, description: '', language: 'Rust', category: 'rag_vector', tags: [],
  stars, today_stars: 10, forks: 5, date: day, updated_at: updatedAt,
})

class JsonResponse {
  constructor(payload, { status = 200, ok = status >= 200 && status < 300 } = {}) {
    this.payload = payload
    this.status = status
    this.ok = ok
  }

  async json() {
    if (this.payload instanceof Error) throw this.payload
    return this.payload
  }
}

function fakeFetch(routes) {
  const calls = []
  const impl = async (url, options) => {
    calls.push({ url, options })
    const entry = routes[url]
    if (typeof entry === 'function') return entry(url, options)
    if (entry instanceof Error) throw entry
    if (entry === undefined) return new JsonResponse({ message: 'Not Found' }, { status: 404 })
    return new JsonResponse(entry)
  }
  impl.calls = calls
  return impl
}

const shards = {
  './data/2026-12.json': shard('2026-12', {
    '2026-12-24': [project('acme/old', 'https://github.com/acme/old', '2026-12-24')],
    '2026-12-25': [
      project('acme/one', 'https://github.com/acme/one', '2026-12-25', 100),
      project('acme/two', 'https://github.com/acme/two', '2026-12-25', 200),
    ],
  }),
  './data/2026-11.json': shard('2026-11', {
    '2026-11-25': [project('acme/old', 'https://github.com/acme/old', '2026-11-25')],
  }),
}

describe('manifest and shard validation', () => {
  it('normalises months, derives missing dates and ranking defaults', () => {
    const raw = manifestFixture()
    delete raw.available_dates
    delete raw.ranking
    const manifest = validateManifest(raw)
    expect(manifest.available_months).toEqual(['2026-12', '2026-11'])
    expect(manifest.available_dates).toEqual(['2026-11-25', '2026-12-24', '2026-12-25'])
    expect(manifest.ranking).toEqual({ rank_by: 'stars', trending_period: 'day' })
    expect(manifest.months['2026-12'].files).toEqual(['data/2026-12.json'])
  })

  it('rejects malformed manifests and unsafe data paths', () => {
    expect(() => validateManifest(null)).toThrow(DataError)
    expect(() => validateManifest({})).toThrow(DataError)
    const traversal = manifestFixture()
    traversal.months['2026-12'].files = ['data/2026-12.json', '../../secrets.json']
    expect(() => validateManifest(traversal)).toThrow(/无效的数据文件路径/)
    const wrongMonth = manifestFixture()
    wrongMonth.months['2026-12'].files = ['data/2026-11.json']
    expect(() => validateManifest(wrongMonth)).toThrow(/无效的数据文件路径/)
  })

  it('validates and merges shard parts, deduping by URL and sorting', () => {
    expect(() => validateShard({ month: '2026-12', part: 1, parts: 2, days: {} }, '2026-12')).not.toThrow()
    expect(() => validateShard({ month: '2026-11', days: {} }, '2026-12')).toThrow(/月份/)
    expect(() => validateShard({ month: '2026-12', days: { 'bad': [] } }, '2026-12')).toThrow(/无效日期/)

    const merged = mergeMonthShards([
      shard('2026-12', { '2026-12-25': [project('acme/one', 'https://x/one', '2026-12-25', 100, '2026-12-25T10:00:00Z')] }),
      shard('2026-12', {
        '2026-12-25': [
          project('acme/one', 'https://x/one', '2026-12-25', 900, '2026-12-25T11:00:00Z'),
          project('acme/two', 'https://x/two', '2026-12-25', 200),
        ],
      }),
    ])
    expect(merged['2026-12-25'].map((item) => item.name)).toEqual(['acme/one', 'acme/two'])
    expect(merged['2026-12-25'][0].stars).toBe(900)
  })
})

describe('DatasetClient lazy loading and caching', () => {
  it('fetches only manifest + latest month first, then lazy-loads and caches older months', async () => {
    const routes = { './data/manifest.json': manifestFixture(), ...shards }
    const fetchImpl = fakeFetch(routes)
    const client = new DatasetClient({ fetchImpl, base: './' })

    const manifest = await client.loadManifest()
    expect(fetchImpl.calls.map((call) => call.url)).toEqual(['./data/manifest.json'])
    expect(manifest.ranking.trending_period).toBe('week')

    const latest = await client.ensureDate('2026-12-25')
    expect(latest.map((item) => item.name)).toEqual(['acme/two', 'acme/one'])
    expect(fetchImpl.calls.map((call) => call.url)).toEqual(['./data/manifest.json', './data/2026-12.json'])
    expect(client.peekMonth('2026-11')).toBeNull()

    const sameMonth = await client.ensureDate('2026-12-24')
    expect(sameMonth).toHaveLength(1)
    expect(fetchImpl.calls).toHaveLength(2)

    const older = await client.ensureDate('2026-11-25')
    expect(older.map((item) => item.name)).toEqual(['acme/old'])
    expect(fetchImpl.calls.map((call) => call.url)).toEqual([
      './data/manifest.json', './data/2026-12.json', './data/2026-11.json',
    ])

    await client.ensureDate('2026-11-25')
    await client.loadMonth('2026-11')
    expect(fetchImpl.calls).toHaveLength(3)
    expect(client.version).toBe(2)
  })

  it('deduplicates concurrent requests for the same month', async () => {
    const routes = { './data/manifest.json': manifestFixture(), ...shards }
    const fetchImpl = fakeFetch(routes)
    const client = new DatasetClient({ fetchImpl })
    await client.loadManifest()
    const [left, right] = await Promise.all([client.loadMonth('2026-12'), client.loadMonth('2026-12')])
    expect(left).toBe(right)
    expect(fetchImpl.calls.filter((call) => call.url.endsWith('2026-12.json'))).toHaveLength(1)
  })

  it('loads every shard part and merges overlapping days', async () => {
    const manifest = manifestFixture()
    manifest.months['2026-12'].files = ['data/2026-12_part1.json', 'data/2026-12_part2.json']
    const routes = {
      './data/manifest.json': manifest,
      './data/2026-12_part1.json': shard('2026-12', { '2026-12-25': [project('acme/one', 'https://x/one', '2026-12-25')] }, 1, 2),
      './data/2026-12_part2.json': shard('2026-12', {
        '2026-12-25': [project('acme/two', 'https://x/two', '2026-12-25', 200)],
        '2026-12-24': [project('acme/old', 'https://x/old', '2026-12-24')],
      }, 2, 2),
    }
    const fetchImpl = fakeFetch(routes)
    const client = new DatasetClient({ fetchImpl })
    await client.loadManifest()
    const day = await client.ensureDate('2026-12-25')
    expect(day.map((item) => item.name)).toEqual(['acme/two', 'acme/one'])
    expect(fetchImpl.calls.map((call) => call.url)).toEqual([
      './data/manifest.json', './data/2026-12_part1.json', './data/2026-12_part2.json',
    ])
  })

  it('surfaces readable errors for missing files, network failure and bad dates', async () => {
    const fetchImpl = fakeFetch({ './data/manifest.json': manifestFixture(), ...shards })
    const client = new DatasetClient({ fetchImpl })
    await client.loadManifest()
    await expect(client.ensureDate('2026-10-01')).rejects.toThrow(/不在可用数据范围/)
    await expect(client.ensureDate('not-a-date')).rejects.toThrow(/日期格式无效/)

    const missingFetch = fakeFetch({ './data/manifest.json': manifestFixture() })
    const missingClient = new DatasetClient({ fetchImpl: missingFetch })
    await missingClient.loadManifest()
    await expect(missingClient.loadMonth('2026-12')).rejects.toThrow(/文件不存在（404）/)
    // A failed month request is not cached, so a later attempt can retry it.
    expect(missingClient.peekMonth('2026-12')).toBeNull()
    expect(missingClient.inflight.size).toBe(0)
  })

  it('handles network rejection and invalid JSON with DataError', async () => {
    const networkClient = new DatasetClient({ fetchImpl: async () => { throw new Error('offline') } })
    await expect(networkClient.loadManifest()).rejects.toThrow(/网络请求失败/)

    const invalid = new DatasetClient({
      fetchImpl: async () => new JsonResponse(new SyntaxError('bad json')),
    })
    await expect(invalid.loadManifest()).rejects.toThrow(/不是有效的 JSON/)

    const invalidRoute = new DatasetClient({
      fetchImpl: fakeFetch({ './data/manifest.json': manifestFixture(), ...shards, './data/2026-12.json': new Error('socket') }),
    })
    await invalidRoute.loadManifest()
    await expect(invalidRoute.loadMonth('2026-12')).rejects.toThrow(/网络请求失败/)
  })

  it('supports an absolute base path such as a GitHub Pages project site', async () => {
    const routes = {
      '/grab-stars/data/manifest.json': manifestFixture(),
      '/grab-stars/data/2026-12.json': shards['./data/2026-12.json'],
    }
    const fetchImpl = fakeFetch(routes)
    const client = new DatasetClient({ fetchImpl, base: '/grab-stars/' })
    await client.loadManifest()
    const day = await client.ensureDate('2026-12-25')
    expect(day).toHaveLength(2)
    expect(fetchImpl.calls.map((call) => call.url)).toEqual([
      '/grab-stars/data/manifest.json', '/grab-stars/data/2026-12.json',
    ])
  })
})

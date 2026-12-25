import { describe, expect, it } from 'vitest'
import {
  buildDonutData,
  categoryOptions,
  filterAndSortProjects,
  languageOptions,
  sumMetric,
  topByMetric,
  topLanguage,
} from '../../src/lib/projects'

const projects = [
  {
    name: 'acme/alpha', description: 'Vector database and RAG engine', language: 'Rust',
    category: 'rag_vector', tags: ['rag', 'search'], stars: 5000, today_stars: 80, forks: 200,
  },
  {
    name: 'acme/beta', description: 'React frontend component library', language: 'TypeScript',
    category: 'frontend_framework', tags: ['react', 'ui'], stars: 9000, today_stars: 30, forks: 600,
  },
  {
    name: 'acme/gamma', description: 'Fast inference engine for LLMs', language: 'Python',
    category: 'inference_mlops', tags: ['llm', 'inference'], stars: 7000, today_stars: 120, forks: 300,
  },
  {
    name: 'acme/delta', description: 'A second Rust RAG utility', language: 'Rust',
    category: 'rag_vector', tags: ['vector'], stars: 3000, today_stars: 20, forks: 50,
  },
]

describe('project filtering and sorting', () => {
  it('filters by language, category and multi-token keywords', () => {
    expect(filterAndSortProjects(projects, { language: 'Rust' }).map((p) => p.name)).toEqual(['acme/alpha', 'acme/delta'])
    expect(filterAndSortProjects(projects, { category: 'rag_vector' })).toHaveLength(2)
    expect(filterAndSortProjects(projects, { query: 'react component' }).map((p) => p.name)).toEqual(['acme/beta'])
    expect(filterAndSortProjects(projects, { query: 'RUST rag' }).map((p) => p.name)).toEqual(['acme/alpha', 'acme/delta'])
    expect(filterAndSortProjects(projects, { query: 'rag', language: 'Rust', category: 'rag_vector' })).toHaveLength(2)
    expect(filterAndSortProjects(projects, { query: 'no-such-token' })).toEqual([])
  })

  it('matches search against human-readable category labels', () => {
    const result = filterAndSortProjects(projects, { query: '向量库' })
    expect(result.map((p) => p.name)).toEqual(['acme/alpha', 'acme/delta'])
  })

  it('sorts by stars, period gain, forks and falls back to stars', () => {
    expect(filterAndSortProjects(projects, { sort: 'stars' }).map((p) => p.name)).toEqual([
      'acme/beta', 'acme/gamma', 'acme/alpha', 'acme/delta',
    ])
    expect(filterAndSortProjects(projects, { sort: 'today_stars' }).map((p) => p.name)).toEqual([
      'acme/gamma', 'acme/alpha', 'acme/beta', 'acme/delta',
    ])
    expect(filterAndSortProjects(projects, { sort: 'forks' }).map((p) => p.name)).toEqual([
      'acme/beta', 'acme/gamma', 'acme/alpha', 'acme/delta',
    ])
    expect(filterAndSortProjects(projects, { sort: 'unknown' }).map((p) => p.name)[0]).toBe('acme/beta')
  })

  it('does not mutate the source array or handle non-arrays unsafely', () => {
    const original = projects.map((p) => p.name)
    filterAndSortProjects(projects, { sort: 'today_stars' })
    expect(projects.map((p) => p.name)).toEqual(original)
    expect(filterAndSortProjects(null)).toEqual([])
  })

  it('derives language/category facets, totals and top lists', () => {
    expect(languageOptions(projects)[0]).toMatchObject({ value: 'Rust', count: 2 })
    expect(categoryOptions(projects)[0]).toMatchObject({ value: 'rag_vector', label: 'RAG/向量库', count: 2 })
    expect(sumMetric(projects, 'today_stars')).toBe(250)
    expect(topByMetric(projects, 'today_stars', 2).map((p) => p.name)).toEqual(['acme/gamma', 'acme/alpha'])
    expect(topLanguage(projects)).toMatchObject({ value: 'Rust', count: 2 })
    expect(sumMetric(undefined, 'stars')).toBe(0)
  })

  it('groups donut slices with an other bucket', () => {
    const data = buildDonutData(projects, 'language', 1)
    expect(data).toEqual([
      { key: 'Rust', value: 2 },
      { key: '__other__', value: 2 },
    ])
    expect(buildDonutData(projects, 'category', 3)).toHaveLength(3)
    expect(buildDonutData([], 'language')).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import {
  formatCompact,
  formatDateLong,
  formatDateTime,
  formatNumber,
  formatPercent,
  languageColor,
  normalizePeriod,
  parseDateOnly,
  relativeTime,
  repoAccent,
  repoInitial,
  splitRepoName,
  toFiniteNumber,
} from '../../src/lib/format'

describe('format helpers', () => {
  it('formats numbers and percentages without leaking NaN', () => {
    expect(formatNumber(1234567)).toBe('1,234,567')
    expect(formatNumber('bad')).toBe('0')
    expect(formatCompact(123456)).not.toMatch(/NaN/)
    expect(formatPercent(33.333, 1)).toBe('33.3%')
    expect(toFiniteNumber(null)).toBe(0)
    expect(toFiniteNumber('42')).toBe(42)
  })

  it('normalises periods and parses calendar dates without UTC drift', () => {
    expect(normalizePeriod('week')).toBe('week')
    expect(normalizePeriod('year')).toBe('day')
    const date = parseDateOnly('2026-12-25')
    expect(date.getFullYear()).toBe(2026)
    expect(date.getMonth()).toBe(11)
    expect(date.getDate()).toBe(25)
    expect(formatDateLong('2026-12-25')).toContain('2026')
    expect(formatDateLong('not-a-date')).toBe('请选择日期')
    expect(parseDateOnly('2026-13-99')).toBeNull()
  })

  it('renders relative and absolute timestamps safely', () => {
    const now = Date.UTC(2026, 11, 25, 12, 0, 0)
    expect(relativeTime(new Date(now - 20_000).toISOString(), now)).toBe('刚刚')
    expect(relativeTime(new Date(now - 2 * 3600_000).toISOString(), now)).toContain('2')
    expect(relativeTime('not-a-date', now)).toBe('时间未知')
    expect(formatDateTime(null)).toBe('暂无')
    expect(formatDateTime('2026-12-25T12:00:00Z')).not.toBe('暂无')
  })

  it('splits repo names and produces stable visual accents', () => {
    expect(splitRepoName('langchain-ai/langchain')).toEqual({ owner: 'langchain-ai', repo: 'langchain' })
    expect(splitRepoName('single')).toEqual({ owner: '', repo: 'single' })
    expect(repoInitial('langchain-ai/langchain')).toBe('L')
    expect(repoAccent('a/b')).toEqual(repoAccent('a/b'))
    expect(languageColor('Python')).toBe('#3572A5')
    expect(languageColor('SomeFutureLanguage')).toMatch(/^#[0-9a-f]{6}$/i)
  })
})

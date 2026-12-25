import { describe, expect, it } from 'vitest'
import bundled from '../../src/config/defaults.json'
import {
  GitHubError,
  decodeBase64Utf8,
  dispatchWorkflow,
  encodeBase64Utf8,
  explainGitHubError,
  getConfigFile,
  putConfigFile,
  validateAccess,
} from '../../src/lib/github'
import { inferRepoDefaults, validateRepoTarget } from '../../src/lib/repoDefaults'

class FakeResponse {
  constructor(status, payload = null) {
    this.status = status
    this.ok = status >= 200 && status < 300
    this.payload = payload
    this.headers = new Map()
  }

  async json() {
    if (this.payload instanceof Error) throw this.payload
    return this.payload
  }
}

function b64(text) {
  return encodeBase64Utf8(text)
}

function filePayload(config = bundled) {
  return {
    type: 'file',
    encoding: 'base64',
    sha: 'sha-current',
    path: 'config/scraper.json',
    content: b64(`${JSON.stringify(config, null, 2)}\n`),
  }
}

describe('GitHub API primitives', () => {
  it('round-trips Unicode through base64', () => {
    const text = '{"name":"开源雷达","emoji":"★"}\n'
    expect(decodeBase64Utf8(encodeBase64Utf8(text))).toBe(text)
    expect(decodeBase64Utf8(encodeBase64Utf8(text).replace(/(.{20})/g, '$1\n'))).toBe(text)
  })

  it('validates repo, write permission and config readability before unlocking', async () => {
    const calls = []
    const fetchImpl = async (url, options) => {
      calls.push({ url, options })
      if (url === 'https://api.github.com/repos/me/my-repo') {
        return new FakeResponse(200, { full_name: 'me/my-repo', default_branch: 'main', permissions: { push: true, admin: false } })
      }
      if (url.startsWith('https://api.github.com/repos/me/my-repo/contents/config/scraper.json')) {
        return new FakeResponse(200, filePayload())
      }
      return new FakeResponse(404, { message: 'Not Found' })
    }
    const access = await validateAccess({
      owner: 'me', repo: 'my-repo', branch: 'feature/config', token: 'pat-placeholder', fetchImpl,
    })
    expect(access.sha).toBe('sha-current')
    expect(access.config.fetch.global_limit).toBe(50)
    expect(calls).toHaveLength(2)
    expect(calls[0].url).toBe('https://api.github.com/repos/me/my-repo')
    expect(calls[1].url).toContain('ref=feature%2Fconfig')
    expect(calls[0].options.headers.Authorization).toBe('Bearer pat-placeholder')
    expect(calls[0].options.headers['X-GitHub-Api-Version']).toBe('2022-11-28')
    expect(calls[0].options.credentials).toBe('omit')
    expect(calls[0].options.body).toBeUndefined()
  })

  it('refuses read-only tokens without attempting to read the config', async () => {
    let count = 0
    const fetchImpl = async () => {
      count += 1
      return new FakeResponse(200, { permissions: { push: false, admin: false, pull: true } })
    }
    await expect(validateAccess({
      owner: 'me', repo: 'my-repo', branch: 'main', token: 'read-only', fetchImpl,
    })).rejects.toMatchObject({ kind: 'no-write', status: 403 })
    expect(count).toBe(1)
    const error = await validateAccess({
      owner: 'me', repo: 'my-repo', branch: 'main', token: 'read-only', fetchImpl,
    }).catch((caught) => caught)
    expect(explainGitHubError(error, 'gate')).toContain('Contents: Read and write')
  })

  it('validates local target input and never calls the network for an invalid target', async () => {
    let called = false
    await expect(validateAccess({
      owner: '', repo: 'repo', branch: 'main', token: 'x', fetchImpl: async () => { called = true },
    })).rejects.toMatchObject({ kind: 'validation' })
    expect(called).toBe(false)
    expect(validateRepoTarget({ owner: 'good', repo: 'repo', branch: 'main' })).toBe('')
    expect(validateRepoTarget({ owner: 'bad owner', repo: 'repo', branch: 'main' })).not.toBe('')
    expect(validateRepoTarget({ owner: 'good', repo: 'repo', branch: 'bad branch' })).not.toBe('')
  })

  it('maps 401, 403, 404 and malformed config to actionable messages', async () => {
    const unauthorized = await getConfigFile({
      owner: 'me', repo: 'repo', branch: 'main', token: 'bad',
      fetchImpl: async () => new FakeResponse(401, { message: 'Bad credentials' }),
    }).catch((error) => error)
    expect(unauthorized).toBeInstanceOf(GitHubError)
    expect(unauthorized.status).toBe(401)
    expect(explainGitHubError(unauthorized, 'gate')).toContain('401')

    const missing = await validateAccess({
      owner: 'me', repo: 'missing', branch: 'main', token: 'x',
      fetchImpl: async () => new FakeResponse(404, { message: 'Not Found' }),
    }).catch((error) => error)
    expect(explainGitHubError(missing, 'gate')).toContain('未找到仓库')

    const malformed = await getConfigFile({
      owner: 'me', repo: 'repo', branch: 'main', token: 'x',
      fetchImpl: async () => new FakeResponse(200, {
        type: 'file', encoding: 'base64', sha: 'sha', content: b64('{not json'),
      }),
    }).catch((error) => error)
    expect(malformed.kind).toBe('config')
    expect(explainGitHubError(malformed, 'gate')).toContain('不是有效的 JSON')
  })
})

describe('config writes and workflow dispatch', () => {
  it('PUTs base64 JSON with the latest SHA and branch, returning the commit URL', async () => {
    const calls = []
    const config = { ...bundled, config_version: 7, meta: { ...bundled.meta, name: '测试配置 ★' } }
    const fetchImpl = async (url, options) => {
      calls.push({ url, options })
      return new FakeResponse(200, {
        content: { sha: 'sha-new' },
        commit: { sha: 'abc123', html_url: 'https://github.com/me/repo/commit/abc123' },
      })
    }
    const result = await putConfigFile({
      owner: 'me', repo: 'repo', branch: 'main', token: 'pat', sha: 'sha-old', config, fetchImpl,
    })
    expect(result).toEqual({
      commitUrl: 'https://github.com/me/repo/commit/abc123',
      commitSha: 'abc123',
      contentSha: 'sha-new',
    })
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://api.github.com/repos/me/repo/contents/config/scraper.json')
    expect(calls[0].options.method).toBe('PUT')
    const body = JSON.parse(calls[0].options.body)
    expect(body.sha).toBe('sha-old')
    expect(body.branch).toBe('main')
    expect(body.message).toContain('v7')
    expect(JSON.parse(decodeBase64Utf8(body.content))).toEqual(config)
    expect(calls[0].options.headers['Content-Type']).toBe('application/json')
  })

  it('surfaces 409 and 422 as conflicts without silently retrying inside the API helper', async () => {
    for (const status of [409, 422]) {
      let count = 0
      const error = await putConfigFile({
        owner: 'me', repo: 'repo', branch: 'main', token: 'pat', sha: 'old', config: bundled,
        fetchImpl: async () => {
          count += 1
          return new FakeResponse(status, { message: 'sha does not match' })
        },
      }).catch((caught) => caught)
      expect(count).toBe(1)
      expect(error.status).toBe(status)
      expect(explainGitHubError(error, 'save')).toContain('自动重试后仍未成功')
    }
  })

  it('dispatches update_data.yml on the selected branch with a POST', async () => {
    const calls = []
    const result = await dispatchWorkflow({
      owner: 'me', repo: 'repo', branch: 'release/next', token: 'pat',
      fetchImpl: async (url, options) => {
        calls.push({ url, options })
        return new FakeResponse(204)
      },
    })
    expect(result).toBe(true)
    expect(calls[0].url).toBe('https://api.github.com/repos/me/repo/actions/workflows/update_data.yml/dispatches')
    expect(calls[0].options.method).toBe('POST')
    expect(JSON.parse(calls[0].options.body)).toEqual({ ref: 'release/next' })
  })

  it('explains missing Actions permission after the save succeeded', async () => {
    const error = await dispatchWorkflow({
      owner: 'me', repo: 'repo', branch: 'main', token: 'pat',
      fetchImpl: async () => new FakeResponse(403, { message: 'Resource not accessible by personal access token' }),
    }).catch((caught) => caught)
    const message = explainGitHubError(error, 'dispatch')
    expect(message).toContain('配置已保存')
    expect(message).toContain('Actions: Read and write')
  })

  it('maps rate-limited 403 responses separately from permission failures', async () => {
    const error = await getConfigFile({
      owner: 'me', repo: 'repo', branch: 'main', token: 'pat',
      fetchImpl: async () => {
        const response = new FakeResponse(403, { message: 'API rate limit exceeded' })
        response.headers.set('x-ratelimit-remaining', '0')
        return response
      },
    }).catch((caught) => caught)
    expect(error.rateLimited).toBe(true)
    expect(explainGitHubError(error, 'gate')).toContain('限流')
  })
})

describe('repository target defaults', () => {
  it('prefers saved settings, then env, then a GitHub Pages URL, with safe validation', () => {
    const storage = {
      value: null,
      getItem() { return this.value },
      setItem(_key, value) { this.value = value },
    }
    const fromPages = inferRepoDefaults({
      locationLike: { hostname: 'octocat.github.io', pathname: '/grab-stars/anything' },
      env: {},
      storage,
    })
    expect(fromPages).toEqual({ owner: 'octocat', repo: 'grab-stars', branch: 'main' })

    const fromEnv = inferRepoDefaults({
      locationLike: { hostname: 'localhost', pathname: '/' },
      env: { VITE_GITHUB_OWNER: 'me', VITE_GITHUB_REPO: 'radar', VITE_GITHUB_BRANCH: 'trunk' },
      storage,
    })
    expect(fromEnv).toEqual({ owner: 'me', repo: 'radar', branch: 'trunk' })

    storage.value = JSON.stringify({ owner: 'saved-owner', repo: 'saved-repo', branch: 'stable' })
    expect(inferRepoDefaults({
      locationLike: { hostname: 'octocat.github.io', pathname: '/grab-stars/' },
      env: { VITE_GITHUB_OWNER: 'env-owner' },
      storage,
    })).toEqual({ owner: 'saved-owner', repo: 'saved-repo', branch: 'stable' })
  })

  it('returns blanks on localhost without saved target or env', () => {
    const emptyStorage = { getItem() { return null }, setItem() {} }
    expect(inferRepoDefaults({
      locationLike: { hostname: '127.0.0.1', pathname: '/' }, env: {}, storage: emptyStorage,
    })).toEqual({ owner: '', repo: '', branch: 'main' })
  })
})

import { validateRepoTarget } from './repoDefaults'

export const GITHUB_API_BASE = 'https://api.github.com'
export const CONFIG_PATH = 'config/scraper.json'
export const WORKFLOW_FILE = 'update_data.yml'

export class GitHubError extends Error {
  constructor(message, { status = null, apiMessage = '', kind = 'api', context = '', rateLimited = false, cause = null } = {}) {
    super(message, cause ? { cause } : undefined)
    this.name = 'GitHubError'
    this.status = status
    this.apiMessage = apiMessage
    this.kind = kind
    this.context = context
    this.rateLimited = rateLimited
  }
}

function encodePathSegment(value) {
  return encodeURIComponent(String(value))
}

function repoBase(owner, repo) {
  return `/repos/${encodePathSegment(owner)}/${encodePathSegment(repo)}`
}

function contentsPath(owner, repo, branch) {
  return `${repoBase(owner, repo)}/contents/${CONFIG_PATH}?ref=${encodeURIComponent(branch)}`
}

export function encodeBase64Utf8(text) {
  const bytes = new TextEncoder().encode(String(text))
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}

export function decodeBase64Utf8(value) {
  const binary = atob(String(value).replace(/\s+/g, ''))
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

async function requestJson(path, {
  token,
  method = 'GET',
  body = undefined,
  fetchImpl = globalThis.fetch,
  signal = undefined,
  context = '',
} = {}) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    Authorization: `Bearer ${token}`,
  }
  const options = {
    method,
    headers,
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal,
  }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    options.body = JSON.stringify(body)
  }

  let response
  try {
    response = await fetchImpl(`${GITHUB_API_BASE}${path}`, options)
  } catch (cause) {
    throw new GitHubError('无法连接 GitHub API，请检查网络后重试。', { kind: 'network', context, cause })
  }

  let payload = null
  if (response.status !== 204) {
    try {
      payload = await response.json()
    } catch {
      payload = null
    }
  }

  if (!response.ok) {
    const apiMessage = typeof payload?.message === 'string' ? payload.message : ''
    const remaining = response.headers?.get?.('x-ratelimit-remaining')
    const rateLimited = response.status === 429 || (
      response.status === 403 && (remaining === '0' || /rate limit/i.test(apiMessage))
    )
    throw new GitHubError(apiMessage || `GitHub API 请求失败（${response.status}）`, {
      status: response.status,
      apiMessage,
      kind: 'api',
      context,
      rateLimited,
    })
  }
  return payload
}

function parseConfigFile(file, branch) {
  if (Array.isArray(file)) {
    throw new GitHubError('目标路径是目录，而不是 scraper.json 文件。', { kind: 'config', context: 'config' })
  }
  if (!file || typeof file.content !== 'string' || (file.encoding && file.encoding !== 'base64')) {
    throw new GitHubError('GitHub 返回的配置文件内容无法解码。', { kind: 'config', context: 'config' })
  }
  let text
  try {
    text = decodeBase64Utf8(file.content)
  } catch (cause) {
    throw new GitHubError('config/scraper.json 的 Base64 内容无法解码。', { kind: 'config', context: 'config', cause })
  }
  try {
    const config = JSON.parse(text)
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('顶层必须是对象')
    return config
  } catch (cause) {
    throw new GitHubError(
      `分支 ${branch} 上的 config/scraper.json 不是有效的 JSON 对象：${cause.message}`,
      { kind: 'config', context: 'config', cause },
    )
  }
}

/**
 * Gate check: repository readable + push permission + config/scraper.json readable.
 * The token is only used for these GitHub API calls and is never persisted here.
 */
export async function validateAccess({ owner, repo, branch, token, fetchImpl = globalThis.fetch }) {
  const targetError = validateRepoTarget({ owner, repo, branch })
  if (targetError) throw new GitHubError(targetError, { kind: 'validation', context: 'target' })
  if (!token) throw new GitHubError('请输入 Fine-grained PAT。', { kind: 'validation', context: 'token' })

  const repository = await requestJson(repoBase(owner, repo), {
    token,
    fetchImpl,
    context: 'repo',
  })
  if (repository?.permissions?.push !== true) {
    throw new GitHubError('Token 没有该仓库的写入权限。', {
      status: 403,
      kind: 'no-write',
      context: 'repo',
    })
  }
  const file = await requestJson(contentsPath(owner, repo, branch), {
    token,
    fetchImpl,
    context: 'config',
  })
  return {
    repository,
    config: parseConfigFile(file, branch),
    sha: file.sha,
  }
}

export async function getConfigFile({ owner, repo, branch, token, fetchImpl = globalThis.fetch }) {
  const file = await requestJson(contentsPath(owner, repo, branch), {
    token,
    fetchImpl,
    context: 'config',
  })
  return { config: parseConfigFile(file, branch), sha: file.sha }
}

export async function putConfigFile({
  owner,
  repo,
  branch,
  token,
  sha,
  config,
  message,
  fetchImpl = globalThis.fetch,
}) {
  const text = `${JSON.stringify(config, null, 2)}\n`
  const payload = await requestJson(`${repoBase(owner, repo)}/contents/${CONFIG_PATH}`, {
    token,
    method: 'PUT',
    fetchImpl,
    context: 'save',
    body: {
      message: message || `chore(config): update scraper rules to v${config.config_version}`,
      content: encodeBase64Utf8(text),
      sha,
      branch,
    },
  })
  return {
    commitUrl: payload?.commit?.html_url || '',
    commitSha: payload?.commit?.sha || '',
    contentSha: payload?.content?.sha || '',
  }
}

export async function dispatchWorkflow({ owner, repo, branch, token, fetchImpl = globalThis.fetch }) {
  await requestJson(
    `${repoBase(owner, repo)}/actions/workflows/${WORKFLOW_FILE}/dispatches`,
    {
      token,
      method: 'POST',
      fetchImpl,
      context: 'dispatch',
      body: { ref: branch },
    },
  )
  return true
}

export function actionsUrl(owner, repo) {
  return `https://github.com/${owner}/${repo}/actions/workflows/${WORKFLOW_FILE}`
}

/** Convert API/network failures into actionable Chinese messages for the UI. */
export function explainGitHubError(error, stage = 'gate') {
  if (!(error instanceof GitHubError)) return error?.message || '操作失败，请稍后重试。'
  if (error.kind === 'network') return error.message
  if (error.kind === 'config') return error.message
  if (error.kind === 'validation') return error.message
  if (error.kind === 'no-write') {
    return 'Token 可以读取仓库，但没有写入权限。请为此 Fine-grained PAT 授予 Contents: Read and write 后重试。'
  }

  const context = error.context || (stage === 'save' ? 'save' : stage === 'dispatch' ? 'dispatch' : '')
  const status = error.status
  if (status === 401) {
    return 'Token 无效或已过期（401）。请确认复制完整、未过期，并且是 Fine-grained PAT。'
  }
  if (status === 403) {
    if (error.rateLimited) return 'GitHub API 暂时限流（403）。请稍等片刻再试。'
    if (context === 'dispatch' || stage === 'dispatch') {
      return '配置已保存，但触发工作流失败（403）。请为 Token 添加 Actions: Read and write，或在 Actions 页面手动运行。'
    }
    return 'Token 权限不足（403）。需要目标仓库的 Contents: Read and write；若已授权，请检查组织 SSO 或仓库规则。'
  }
  if (status === 404) {
    if (context === 'dispatch' || stage === 'dispatch') {
      return '配置已保存，但未找到 update_data.yml 工作流（404）。请确认文件存在于默认分支，且 Token 具备 Actions: Read and write。'
    }
    if (context === 'config' || context === 'save' || stage === 'save') {
      return '未找到 config/scraper.json 或目标分支（404）。请确认分支名，且仓库中已存在该配置文件。'
    }
    return '未找到仓库（404）。请检查 owner、repo，以及 Token 是否授权访问此仓库。'
  }
  if (status === 409 || status === 422) {
    if (context === 'save' || stage === 'save') {
      return `仓库配置在保存时发生冲突（${status}），自动重试后仍未成功。请再点击一次保存。${error.apiMessage ? `（${error.apiMessage}）` : ''}`
    }
    return `GitHub 拒绝了请求（${status}）：${error.apiMessage || '参数或分支规则校验失败'}`
  }
  return `GitHub API 请求失败（${status ?? '未知'}）${error.apiMessage ? `：${error.apiMessage}` : ''}`
}

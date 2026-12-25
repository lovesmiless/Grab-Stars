export const REPO_TARGET_KEY = 'grabstars:repo-target'
const OWNER_REPO_RE = /^[A-Za-z0-9_.-]+$/

export function validateRepoTarget({ owner, repo, branch }) {
  if (!owner || !OWNER_REPO_RE.test(owner) || owner === '.' || owner === '..') {
    return '请输入有效的 GitHub owner（仅字母、数字、点、下划线和连字符）'
  }
  if (!repo || !OWNER_REPO_RE.test(repo) || repo === '.' || repo === '..') {
    return '请输入有效的仓库名（仅字母、数字、点、下划线和连字符）'
  }
  if (!branch || /\s/.test(branch) || branch.startsWith('/') || branch.endsWith('/')) {
    return '请输入有效的分支名（不能包含空格，也不能以斜杠开头或结尾）'
  }
  return ''
}

function readSaved(storage) {
  try {
    const raw = storage?.getItem(REPO_TARGET_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

/**
 * Pick sensible, non-sensitive defaults for the gate:
 * saved target > VITE_GITHUB_* > current GitHub Pages URL > localhost blanks.
 */
export function inferRepoDefaults({
  locationLike = globalThis.location,
  env = import.meta.env || {},
  storage = null,
} = {}) {
  const saved = readSaved(storage) || {}
  const hostname = String(locationLike?.hostname || '')
  const pathParts = String(locationLike?.pathname || '').split('/').filter(Boolean)
  const pagesOwner = hostname.endsWith('.github.io') ? hostname.split('.')[0] : ''
  const pagesRepo = hostname.endsWith('.github.io') ? pathParts[0] || '' : ''

  const clean = (value) => (typeof value === 'string' ? value.trim() : '')
  const owner = clean(saved.owner) || clean(env.VITE_GITHUB_OWNER) || pagesOwner
  const repo = clean(saved.repo) || clean(env.VITE_GITHUB_REPO) || pagesRepo
  const branch = clean(saved.branch) || clean(env.VITE_GITHUB_BRANCH) || 'main'

  return {
    owner: OWNER_REPO_RE.test(owner) ? owner : '',
    repo: OWNER_REPO_RE.test(repo) ? repo : '',
    branch,
  }
}

export function saveRepoTarget({ owner, repo, branch }, storage = null) {
  try {
    const target = storage || globalThis.localStorage
    target?.setItem(REPO_TARGET_KEY, JSON.stringify({ owner, repo, branch }))
  } catch {
    /* Remembering non-sensitive defaults is optional. */
  }
}

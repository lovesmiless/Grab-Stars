// End-to-end smoke test for the built static site.
// - starts Python's http.server on a private port unless E2E_URL is supplied
// - uses the installed Chrome/Edge through playwright-core
// - mocks only api.github.com: all dashboard and data requests hit the real built site
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright-core'

const ROOT = path.resolve(import.meta.dirname, '..')
const GOOD_TOKEN = 'demo-token-not-real'
const draftKey = 'grabstars:draft:v1:me/demo@main'
const preferredPort = 4174
let server = null
let browser = null
const problems = []
const dataRequests = []
let apiCalls = []
let putAttempts = 0
let dispatchCalls = 0
let remoteConfig = null
let remoteSha = 'sha-1'
let denyDispatch = false
let lastPutConfig = null

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean)
  return candidates.find((candidate) => existsSync(candidate))
}

async function waitForServer(url, timeoutMs = 12000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${url}/data/manifest.json`)
      if (response.ok) return
    } catch {
      /* keep polling */
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw new Error(`Static server did not become ready at ${url}`)
}

function corsHeaders(extra = {}) {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'Authorization, Content-Type, X-GitHub-Api-Version, Accept',
    'access-control-allow-methods': 'GET, PUT, POST, OPTIONS',
    'access-control-expose-headers': 'etag, x-ratelimit-remaining, x-ratelimit-reset',
    ...extra,
  }
}

async function fulfill(route, status, payload) {
  if (status === 204) {
    await route.fulfill({ status, headers: corsHeaders() })
    return
  }
  await route.fulfill({
    status,
    headers: corsHeaders({ 'content-type': 'application/json; charset=utf-8' }),
    body: JSON.stringify(payload),
  })
}

/**
 * Install the mock GitHub API. It intentionally returns 401 for bad tokens,
 * 409 once for a stale SHA, and can deny workflow dispatch to emulate a PAT
 * that has Contents: write but not Actions: write.
 */
async function installGitHubMock(page, initialConfig) {
  remoteConfig = initialConfig
  remoteSha = 'sha-1'
  putAttempts = 0
  dispatchCalls = 0
  remoteSha = 'sha-1'
  denyDispatch = false
  lastPutConfig = null
  apiCalls = []

  const contents = () => ({
    type: 'file',
    encoding: 'base64',
    sha: remoteSha,
    path: 'config/scraper.json',
    content: Buffer.from(`${JSON.stringify(remoteConfig, null, 2)}\n`, 'utf8').toString('base64'),
  })

  await page.route('https://api.github.com/**', async (route) => {
    const request = route.request()
    const method = request.method()
    const url = new URL(request.url())
    const auth = request.headers()['authorization'] || ''
    apiCalls.push({ method, path: url.pathname + url.search, auth })

    if (method === 'OPTIONS') {
      await fulfill(route, 204)
      return
    }
    if (auth !== `Bearer ${GOOD_TOKEN}`) {
      await fulfill(route, 401, { message: 'Bad credentials' })
      return
    }

    if (method === 'GET' && url.pathname === '/repos/me/demo') {
      await fulfill(route, 200, {
        full_name: 'me/demo',
        default_branch: 'main',
        permissions: { admin: false, maintain: false, push: true, triage: false, pull: true },
      })
      return
    }

    if (url.pathname === '/repos/me/demo/contents/config/scraper.json') {
      if (method === 'GET') {
        await fulfill(route, 200, contents())
        return
      }
      if (method === 'PUT') {
        putAttempts += 1
        const body = JSON.parse(request.postData() || '{}')
        if (putAttempts === 1 && body.sha === 'sha-1') {
          // Simulate another committer updating the config between our GET and PUT.
          remoteConfig = {
            ...remoteConfig,
            config_version: 5,
            meta: { ...remoteConfig.meta, description: '并发修改：来自另一个提交者' },
          }
          remoteSha = 'sha-fresh'
          await fulfill(route, 409, { message: 'config/scraper.json does not match sha-1' })
          return
        }
        if (body.sha === 'sha-fresh') {
          lastPutConfig = JSON.parse(Buffer.from(body.content, 'base64').toString('utf8'))
          remoteConfig = lastPutConfig
          remoteSha = 'sha-6'
          await fulfill(route, 200, {
            content: { sha: remoteSha, path: 'config/scraper.json' },
            commit: {
              sha: 'commit-abc123',
              html_url: 'https://github.com/me/demo/commit/commit-abc123',
            },
          })
          return
        }
        if (body.sha === 'sha-6') {
          lastPutConfig = JSON.parse(Buffer.from(body.content, 'base64').toString('utf8'))
          remoteConfig = lastPutConfig
          remoteSha = 'sha-7'
          await fulfill(route, 200, {
            content: { sha: remoteSha, path: 'config/scraper.json' },
            commit: {
              sha: 'commit-def456',
              html_url: 'https://github.com/me/demo/commit/commit-def456',
            },
          })
          return
        }
        await fulfill(route, 422, { message: 'Unexpected sha in smoke test' })
        return
      }
    }

    if (method === 'POST' && url.pathname === '/repos/me/demo/actions/workflows/update_data.yml/dispatches') {
      dispatchCalls += 1
      if (denyDispatch) {
        await fulfill(route, 403, { message: 'Resource not accessible by personal integration' })
        return
      }
      const body = JSON.parse(request.postData() || '{}')
      assert.equal(body.ref, 'main')
      await fulfill(route, 204)
      return
    }

    await fulfill(route, 404, { message: 'Not Found in smoke mock' })
  })
}

async function main() {
  const chrome = findChrome()
  if (!chrome) throw new Error('Set CHROME_PATH to a Chrome/Chromium/Edge executable')
  if (!existsSync(path.join(ROOT, 'dist', 'index.html'))) {
    throw new Error('dist/ is missing. Run `npm run build` first.')
  }
  const baseUrl = (process.env.E2E_URL || `http://127.0.0.1:${preferredPort}`).replace(/\/$/, '')
  if (!process.env.E2E_URL) {
    server = spawn(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), [
      '-m', 'http.server', String(preferredPort), '--bind', '127.0.0.1', '--directory', 'dist',
    ], { cwd: ROOT, stdio: 'ignore' })
    await waitForServer(baseUrl)
  }

  browser = await chromium.launch({ executablePath: chrome, headless: true })
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1020 },
    colorScheme: 'light',
    acceptDownloads: true,
  })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseUrl).origin }).catch(() => {})
  const page = await context.newPage()
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) {
      problems.push(`console: ${message.text()}`)
    }
  })
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.origin === new URL(baseUrl).origin && url.pathname.startsWith('/data/')) {
      dataRequests.push(url.pathname)
    }
  })

  const shots = path.join(ROOT, 'docs', 'screenshots')
  await mkdir(shots, { recursive: true })

  // ---------- Dashboard: initial lazy load ----------
  await page.goto(baseUrl, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="stat-card"]')
  await page.waitForSelector('[data-testid="project-card"]')
  await page.waitForTimeout(350)
  assert.equal(await page.locator('[data-testid="stat-card"]').count(), 4, 'four summary cards')
  assert.equal(await page.locator('[data-testid="project-card"]').count(), 8, 'first page shows eight projects')
  assert.equal(await page.locator('canvas').count(), 2, 'donut and bar charts render on canvas')
  assert.deepEqual(
    dataRequests,
    ['/data/manifest.json', '/data/2026-12.json'],
    'first screen only requests manifest and the latest month',
  )
  assert.ok(!dataRequests.some((url) => url.includes('2026-11')), 'older month is not fetched on first paint')
  assert.match(await page.locator('#projects-title').locator('..').innerText(), /54/)
  assert.ok(await page.locator('[data-testid="project-card"] a').first().getAttribute('href').then((href) => href.startsWith('https://github.com/')))
  assert.ok((await page.locator('body').innerText()).includes('演示数据'), 'demo badge is visible for bundled seed data')
  await page.screenshot({ path: path.join(shots, 'dashboard-hero.png') })

  // Filters, search, sort, show-more.
  const firstByStars = await page.locator('[data-testid="project-card"] a').first().innerText()
  await page.getByTestId('show-more').click()
  assert.equal(await page.locator('[data-testid="project-card"]').count(), 16, 'show more adds eight cards')
  await page.getByTestId('sort-projects').selectOption('today_stars')
  const firstByGrowth = await page.locator('[data-testid="project-card"] a').first().innerText()
  assert.notEqual(firstByGrowth, firstByStars, 'sorting by period growth changes the first card')
  await page.getByTestId('project-search').fill('langchain')
  await page.waitForTimeout(100)
  assert.equal(await page.locator('[data-testid="project-card"]').count(), 1, 'keyword search narrows to one repo')
  assert.match(await page.locator('[aria-live="polite"]').innerText(), /找到\s*1\s*个项目/)
  await page.getByTestId('project-search').fill('no-such-project-xyz')
  await page.waitForTimeout(100)
  assert.equal(await page.locator('[data-testid="project-card"]').count(), 0, 'empty search state')
  assert.ok((await page.locator('body').innerText()).includes('没有匹配的项目'))
  await page.locator('[data-testid="reset-filters"]').click()
  await page.getByTestId('filter-language').selectOption('Rust')
  await page.getByTestId('filter-category').selectOption('rag_vector')
  await page.waitForTimeout(100)
  assert.equal(await page.locator('[data-testid="project-card"]').count(), 2, 'language + category combination filter')
  const filteredText = await page.locator('[data-testid="project-card"]').allInnerTexts()
  const filteredHrefs = await page.locator('[data-testid="project-card"] a').evaluateAll((links) => links.map((link) => link.getAttribute('href')))
  assert.ok(filteredHrefs.includes('https://github.com/qdrant/qdrant'), 'combined filter includes qdrant')
  assert.ok(filteredHrefs.includes('https://github.com/chroma-core/chroma'), 'combined filter includes chroma')
  assert.ok(filteredText.every((text) => text.includes('RAG/向量库') && text.includes('Rust')), 'combined filter only returns matching language/category')
  await page.locator('[data-testid="reset-filters"]').click()
  await page.waitForTimeout(100)
  assert.equal(await page.locator('[data-testid="project-card"]').count(), 8, 'reset restores first page')
  assert.match(await page.locator('[aria-live="polite"]').innerText(), /找到\s*54\s*个项目/)

  // Theme toggle (drives both CSS and chart text colours).
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(180)
  await page.screenshot({ path: path.join(shots, 'dashboard-light.png'), fullPage: true })
  await page.getByTestId('theme-toggle').click()
  await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
  assert.equal(await page.evaluate(() => localStorage.getItem('grabstars:theme')), 'dark')
  await page.waitForTimeout(700)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(180)
  await page.screenshot({ path: path.join(shots, 'dashboard-dark.png'), fullPage: true })
  await page.getByTestId('theme-toggle').click()
  await page.waitForFunction(() => !document.documentElement.classList.contains('dark'))

  // Cross-month date navigation is lazy and cached.
  await page.getByTestId('date-select').selectOption('2026-11-25')
  await page.waitForFunction(() => document.querySelector('#explore')?.innerText.includes('2026年11月25日'))
  await page.waitForSelector('[data-testid="project-card"]')
  assert.equal(dataRequests.filter((url) => url === '/data/2026-11.json').length, 1, 'November shard fetched once')
  assert.equal(dataRequests.filter((url) => url === '/data/2026-12.json').length, 1, 'December shard not refetched')
  await page.getByTestId('date-select').selectOption('2026-12-25')
  await page.waitForFunction(() => document.querySelector('#explore')?.innerText.includes('2026年12月25日'))
  await page.getByTestId('date-select').selectOption('2026-11-25')
  await page.waitForFunction(() => document.querySelector('#explore')?.innerText.includes('2026年11月25日'))
  assert.equal(dataRequests.filter((url) => url === '/data/2026-11.json').length, 1, 'November shard served from memory cache')
  await page.getByTestId('date-select').selectOption('2026-12-25')
  await page.waitForFunction(() => document.querySelector('#explore')?.innerText.includes('2026年12月25日'))
  await page.waitForTimeout(250)

  // Mobile layout check + screenshot.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(450)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  assert.ok(overflow <= 1, `mobile layout must not overflow horizontally (overflow=${overflow}px)`)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(180)
  await page.screenshot({ path: path.join(shots, 'dashboard-mobile.png'), fullPage: true })
  await page.setViewportSize({ width: 1440, height: 1020 })
  await page.waitForTimeout(250)

  // ---------- Settings gate and configuration flow ----------
  // Use the immutable bundled defaults as the mock's initial remote file. This
  // keeps the smoke test valid even after a deployed repo has custom settings.
  const initialConfig = JSON.parse(readFileSync(path.join(ROOT, 'src', 'config', 'defaults.json'), 'utf8'))
  await installGitHubMock(page, initialConfig)
  await page.getByTestId('nav-settings').click()
  await page.waitForSelector('#gate-title')
  assert.equal(await page.locator('[data-testid="save-config"]').count(), 0, 'settings form is not present before validation')
  for (const field of ['gate-owner', 'gate-repo', 'gate-branch', 'gate-pat']) {
    assert.equal(await page.getByTestId(field).count(), 1, `gate field ${field}`)
  }
  assert.equal(await page.getByTestId('gate-pat').getAttribute('type'), 'password', 'PAT is masked by default')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(180)
  await page.screenshot({ path: path.join(shots, 'gate-light.png'), fullPage: true })

  await page.getByTestId('gate-owner').fill('me')
  await page.getByTestId('gate-repo').fill('demo')
  await page.getByTestId('gate-branch').fill('main')
  await page.getByTestId('gate-pat').fill('bad-token')
  await page.getByTestId('gate-submit').click()
  await page.waitForSelector('[data-testid="gate-error"]')
  assert.match(await page.getByTestId('gate-error').innerText(), /401/, '401 is explained on the gate')
  assert.equal(await page.locator('#gate-title').count(), 1, 'gate stays locked after an invalid token')
  assert.equal(await page.locator('[data-testid="save-config"]').count(), 0)
  const storageAfterFailedGate = await page.evaluate(() => JSON.stringify({ ...localStorage }))
  assert.ok(!storageAfterFailedGate.includes('bad-token'), 'failed token is never persisted to localStorage')

  // Valid token -> unlock; the first PUT gets 409 and the retry must refresh SHA.
  await page.getByTestId('gate-pat').fill(GOOD_TOKEN)
  await page.getByTestId('gate-submit').click()
  await page.waitForSelector('[data-testid="save-config"]')
  await page.waitForTimeout(350)
  assert.equal(await page.locator('#global-limit').inputValue(), '50', 'remote config loaded')
  assert.equal(await page.getByTestId('dirty-status').innerText(), '已与仓库同步')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(180)
  await page.screenshot({ path: path.join(shots, 'settings-light.png'), fullPage: true })
  await page.screenshot({ path: path.join(shots, 'settings-overview.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(450)
  const settingsOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  assert.ok(settingsOverflow <= 1, `settings must not overflow horizontally on mobile (overflow=${settingsOverflow}px)`)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(180)
  await page.screenshot({ path: path.join(shots, 'settings-mobile.png'), fullPage: true })
  await page.setViewportSize({ width: 1440, height: 1020 })
  await page.waitForTimeout(300)
  const storageAfterUnlock = await page.evaluate(() => JSON.stringify({ ...localStorage }))
  assert.ok(!storageAfterUnlock.includes(GOOD_TOKEN), 'valid token is not in localStorage after unlock')

  // Apply the AI preset; this must only change the in-memory form + draft.
  await page.getByTestId('preset-ai').click()
  await page.waitForSelector('[data-testid="draft-banner"]', { state: 'detached' }).catch(() => {})
  await page.waitForFunction((key) => {
    const raw = localStorage.getItem(key)
    if (!raw) return false
    try {
      const draft = JSON.parse(raw).config
      return draft.fetch.rank_by === 'trending_stars' && draft.fetch.trending_period === 'week'
    } catch {
      return false
    }
  }, draftKey)
  const rawDraft = await page.evaluate((key) => localStorage.getItem(key), draftKey)
  const draftPayload = JSON.parse(rawDraft)
  assert.equal(draftPayload.config.config_version, 1, 'draft keeps the remote version until saved')
  assert.equal(draftPayload.config.fetch.categories.filter((item) => item.enabled).length, 4)
  assert.ok(!rawDraft.includes(GOOD_TOKEN), 'draft contains no token')
  assert.ok(!/"(token|authorization|pat)"/i.test(rawDraft), 'draft has no credential fields')
  assert.ok((await page.locator('aside').innerText()).includes('周榜'), 'summary updates to weekly trend')
  assert.equal(await page.locator('[data-testid="form-errors"]').count(), 0, 'AI preset is valid')
  assert.equal(await page.getByTestId('save-config').isEnabled(), true)

  // Enable immediate workflow dispatch and save.
  await page.getByRole('switch', { name: '保存后立即触发抓取' }).click()
  await page.getByTestId('save-config').click()
  await page.waitForSelector('[data-testid="save-result"]')
  await page.waitForSelector('[data-testid="trigger-result"]')
  const saveResultText = await page.getByTestId('save-result').innerText()
  assert.match(saveResultText, /已覆盖仓库配置/)
  assert.match(saveResultText, /已自动处理一次 SHA 冲突/, 'conflict retry is reported')
  assert.match(saveResultText, /提交 v6/, 'version increments against the refreshed remote version')
  assert.match(await page.getByTestId('trigger-result').innerText(), /抓取工作流已触发/)
  assert.equal(putAttempts, 2, 'conflict produced exactly one automatic retry')
  assert.equal(dispatchCalls, 1, 'workflow dispatch called once')
  assert.equal(lastPutConfig.config_version, 6, 'retry used refreshed version')
  assert.equal(lastPutConfig.meta.name, 'AI 专项监控')
  assert.equal(lastPutConfig.fetch.rank_by, 'trending_stars')
  assert.equal(lastPutConfig.fetch.trending_period, 'week')
  assert.equal(await page.getByTestId('commit-link').getAttribute('href'), 'https://github.com/me/demo/commit/commit-abc123')
  assert.match(await page.locator('aside').innerText(), /仓库 v6/, 'version badge reflects saved config')
  await page.waitForFunction((key) => localStorage.getItem(key) === null, draftKey)
  assert.equal(await page.getByTestId('save-error').count(), 0)
  assert.ok(!JSON.stringify(lastPutConfig).toLowerCase().includes('token'), 'saved JSON has no token')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(180)
  await page.screenshot({ path: path.join(shots, 'settings-saved.png'), fullPage: true })

  // Contents write succeeded but Actions permission is missing: config stays saved and the UI says so.
  denyDispatch = true
  await page.getByTestId('save-config').click()
  await page.waitForFunction(() => {
    const box = document.querySelector('[data-testid="trigger-result"]')
    return box && box.innerText.includes('触发抓取失败')
  })
  const deniedText = await page.getByTestId('trigger-result').innerText()
  assert.match(deniedText, /配置已保存，但触发抓取失败/)
  assert.match(deniedText, /Actions: Read and write/)
  assert.match(await page.getByTestId('save-result').innerText(), /已覆盖仓库配置/, 'save confirmation remains after dispatch failure')
  assert.equal(putAttempts, 3, 'second save is a normal single PUT')
  assert.equal(dispatchCalls, 2)
  denyDispatch = false

  // Unsaved draft survives a lock and is restored only after the gate passes again.
  await page.getByTestId('preset-strict').click()
  await page.waitForFunction((key) => {
    const raw = localStorage.getItem(key)
    if (!raw) return false
    try {
      return JSON.parse(raw).config.fetch.global_limit === 20
    } catch {
      return false
    }
  }, draftKey)
  await page.getByTestId('lock-button').click()
  await page.waitForSelector('#gate-title')
  assert.equal(await page.locator('[data-testid="save-config"]').count(), 0, 'lock returns to the gate')
  const rawAfterLock = await page.evaluate((key) => localStorage.getItem(key), draftKey)
  assert.ok(rawAfterLock && JSON.parse(rawAfterLock).config.fetch.global_limit === 20, 'draft flushed before lock')
  assert.ok(!JSON.stringify(await page.evaluate(() => ({ ...localStorage }))).includes(GOOD_TOKEN))
  assert.equal(await page.getByTestId('gate-pat').inputValue(), '', 'PAT input is blank after locking')
  await page.getByTestId('gate-pat').fill(GOOD_TOKEN)
  await page.getByTestId('gate-submit').click()
  await page.waitForSelector('[data-testid="save-config"]')
  await page.waitForSelector('[data-testid="draft-banner"]')
  assert.equal(await page.locator('#global-limit').inputValue(), '20', 'draft config restored')
  assert.equal(await page.getByTestId('preset-strict').getAttribute('aria-pressed'), 'true')
  await page.waitForFunction(() => document.querySelector('[data-testid="dirty-status"]')?.innerText.includes('草稿已自动保存'))
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(180)
  await page.screenshot({ path: path.join(shots, 'settings-draft-restored.png'), fullPage: true })

  // Discard the draft and load the actual remote config (AI preset v7).
  await page.getByTestId('use-remote-config').click()
  await page.waitForSelector('[data-testid="draft-banner"]', { state: 'detached' })
  assert.equal(await page.locator('#global-limit').inputValue(), '30', 'discard loads remote AI config')
  assert.equal(await page.getByTestId('preset-ai').getAttribute('aria-pressed'), 'true')
  await page.waitForFunction((key) => localStorage.getItem(key) === null, draftKey)

  // Offline fallbacks: copy and download must not contain credentials.
  await page.getByTestId('copy-json').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="copy-json"]')?.innerText.includes('已复制'))
  const exportedText = await page.evaluate(() => document.querySelector('[data-testid="export-config"]') ? 'ok' : 'missing')
  assert.equal(exportedText, 'ok')
  const downloadPromise = page.waitForEvent('download')
  await page.getByTestId('export-config').click()
  const download = await downloadPromise
  assert.equal(download.suggestedFilename(), 'scraper.json')
  const downloadPath = await download.path()
  const downloadedText = readFileSync(downloadPath, 'utf8')
  const downloaded = JSON.parse(downloadedText)
  assert.equal(downloaded.config_version, 7)
  assert.equal(downloaded.fetch.rank_by, 'trending_stars')
  assert.ok(!downloadedText.includes(GOOD_TOKEN))
  assert.ok(!Object.prototype.hasOwnProperty.call(downloaded, 'token'))
  await page.getByTestId('copy-json').click().catch(() => {}) // second click just resets the label timer

  // Lock again, then reload: unlocking is intentionally per page load (memory only).
  await page.getByTestId('lock-button').click()
  await page.waitForSelector('#gate-title')
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="stat-card"]')
  await page.getByTestId('nav-settings').click()
  await page.waitForSelector('#gate-title')
  assert.equal(await page.locator('[data-testid="save-config"]').count(), 0, 'settings stay gated after reload')
  assert.equal(await page.getByTestId('gate-pat').inputValue(), '', 'no token is restored after reload')
  const allStorage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))
  assert.ok(!allStorage.includes(GOOD_TOKEN), 'token never persisted to web storage')
  assert.ok(!allStorage.includes('bad-token'))
  assert.deepEqual(problems, [], 'no unexpected browser errors or page errors')

  console.log(JSON.stringify({
    ok: true,
    checks: {
      initialDataRequests: ['/data/manifest.json', '/data/2026-12.json'],
      dataRequests,
      putAttempts,
      dispatchCalls,
      finalRemoteVersion: remoteConfig.config_version,
      screenshots: ['dashboard-hero.png', 'dashboard-light.png', 'dashboard-dark.png', 'dashboard-mobile.png', 'gate-light.png', 'settings-overview.png', 'settings-light.png', 'settings-mobile.png', 'settings-saved.png', 'settings-draft-restored.png'],
    },
  }, null, 2))
}

try {
  await main()
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  if (browser) await browser.close().catch(() => {})
  if (server) server.kill()
  if (problems.length) console.error('Browser problems:', problems)
}

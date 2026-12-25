// Developer utility: capture dashboard screenshots from an already-running site.
// Usage: node scripts/ui-snapshot.mjs http://127.0.0.1:4173
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright-core'

const baseUrl = process.argv[2] || 'http://127.0.0.1:4173'
const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean)
const executablePath = candidates.find((candidate) => existsSync(candidate))
if (!executablePath) throw new Error('Set CHROME_PATH to a Chrome/Chromium executable')

const docs = path.resolve('docs/screenshots')
await mkdir(docs, { recursive: true })
const browser = await chromium.launch({ executablePath, headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1050 }, deviceScaleFactor: 1 })
const problems = []
page.on('console', (message) => {
  if (message.type() === 'error' || message.type() === 'warning') problems.push(`${message.type()}: ${message.text()}`)
})
page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))
await page.emulateMedia({ colorScheme: 'light' })
await page.goto(baseUrl, { waitUntil: 'networkidle' })
await page.waitForSelector('[data-testid="stat-card"]')
await page.waitForTimeout(800)
await page.evaluate(() => window.scrollTo(0, 0))
await page.waitForTimeout(180)
await page.screenshot({ path: path.join(docs, 'dashboard-light.png'), fullPage: true })
await page.setViewportSize({ width: 390, height: 844 })
await page.waitForTimeout(400)
await page.evaluate(() => window.scrollTo(0, 0))
await page.waitForTimeout(180)
await page.screenshot({ path: path.join(docs, 'dashboard-mobile.png'), fullPage: true })
await page.setViewportSize({ width: 1440, height: 1050 })
await page.waitForTimeout(250)
await page.getByTestId('theme-toggle').click()
await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
await page.waitForTimeout(700)
await page.evaluate(() => window.scrollTo(0, 0))
await page.waitForTimeout(180)
await page.screenshot({ path: path.join(docs, 'dashboard-dark.png'), fullPage: true })
console.log(JSON.stringify({ screenshots: docs, problems }, null, 2))
await browser.close()

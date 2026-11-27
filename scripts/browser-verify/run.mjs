/**
 * Browser verification runner.
 *
 *   npm run verify:browser                 # all suites
 *   npm run verify:browser -- transforms   # only suites whose file name contains "transforms"
 *
 * Environment (all optional):
 *   VERIFY_PORT  port for the temporary dev server (default 5199)
 *   VERIFY_URL   use an already-running server instead of starting one
 *   EDGE_PATH    full path to msedge.exe if Playwright cannot find Edge on its own
 *
 * Screenshots are written to scripts/browser-verify/output/ (git-ignored).
 */
import { mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createReporter, ensureOutputDir, launchBrowser, OUTPUT_DIR, ROOT, startDevServer } from './lib.mjs'

const filter = process.argv[2]
// Suites that are not tests (they only produce files) are listed here and run only when asked for by name,
// so a normal `npm run verify:browser` never rewrites tracked files.
const OPT_IN = ['screenshots']
const suiteFiles = readdirSync(join(ROOT, 'scripts', 'browser-verify', 'suites'))
  .filter((file) => file.endsWith('.mjs'))
  .filter((file) => (filter ? file.includes(filter) : !OPT_IN.some((name) => file.includes(name))))
  .sort()

if (suiteFiles.length === 0) {
  console.error(`No suites match "${filter}"`)
  process.exit(2)
}

ensureOutputDir()
const reporter = createReporter()
let server = null
let browser = null
let crashed = false

try {
  const url = process.env.VERIFY_URL ?? (server = await startDevServer(Number(process.env.VERIFY_PORT ?? 5199))).url
  browser = await launchBrowser()

  for (const file of suiteFiles) {
    const suite = await import(pathToFileURL(join(ROOT, 'scripts', 'browser-verify', 'suites', file)).href)
    reporter.setSuite(suite.title ?? file)
    const errors = []

    /** Opens a fresh page (fresh app state) and starts collecting console errors. */
    const open = async (viewport = { width: 1440, height: 900 }) => {
      const page = await browser.newPage({ viewport })
      page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
      page.on('pageerror', (error) => errors.push(String(error)))
      await page.goto(url)
      await page.waitForSelector('[data-testid="canvas-stage"]')
      return page
    }

    /** Saves a screenshot to the git-ignored output folder, or to docs/images when `toDocs` is true. */
    const shot = (page, name, toDocs = false) => {
      const dir = toDocs ? join(ROOT, 'docs', 'images') : OUTPUT_DIR
      mkdirSync(dir, { recursive: true })
      return page.screenshot({ path: join(dir, `${name}.png`) })
    }

    try {
      await suite.run({ open, shot, check: reporter.check })
    } catch (error) {
      // A thrown error (e.g. a handle was not found) is a failure of the suite, not a crash of the runner.
      reporter.check(`suite ran to completion (${file})`, false, error instanceof Error ? error.message : String(error))
    }
    const real = errors.filter((message) => !/favicon/i.test(message))
    reporter.check('no console errors or page errors', real.length === 0, real.join(' | '))
  }
} catch (error) {
  crashed = true
  console.error(`\nRunner failed: ${error instanceof Error ? error.message : error}`)
} finally {
  await browser?.close()
  server?.stop()
}

const failed = reporter.results.filter((result) => !result.ok)
console.log(`\n${reporter.results.length - failed.length} of ${reporter.results.length} checks passed`)
if (failed.length > 0) {
  console.log('Failed:')
  for (const result of failed) console.log(`  [${result.suite}] ${result.name}`)
}
process.exit(crashed || failed.length > 0 ? 1 : 0)

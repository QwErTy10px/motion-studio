/**
 * Performance report (a measurement, not a pass/fail test).
 *
 *   npm run perf:browser
 *
 * Builds the production bundle, serves it, adds N elements, and measures what the browser does
 * during a real mouse drag of the selected element: main-thread task time per mouse move
 * (from the Chrome DevTools Protocol), and how many OTHER canvas elements had their DOM touched
 * (should be 0: unchanged elements must not be re-rendered).
 *
 * Numbers vary by machine. Compare runs on the same machine, before and after a change.
 * Environment: VERIFY_PORT (default 5197), PERF_COUNTS (comma list, default 24,100,300), EDGE_PATH (see run.mjs).
 */
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { dragFrom, launchBrowser, pointOf, readElement, ROOT, stageOrigin, startDevServer } from './lib.mjs'

// The counts used in every earlier measurement (ARCHITECTURE section 10). PERF_COUNTS=1000 measures another size.
const COUNTS = (process.env.PERF_COUNTS ?? '24,100,300').split(',').map(Number)
const MOVES = 120

console.log('Building production bundle…')
const build = spawnSync(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], { cwd: ROOT, encoding: 'utf8' })
if (build.status !== 0) {
  console.error(build.stdout, build.stderr)
  process.exit(1)
}

const server = await startDevServer(Number(process.env.VERIFY_PORT ?? 5197), 'preview')
const browser = await launchBrowser()

const metric = (list, name) => list.find((entry) => entry.name === name)?.value ?? 0

try {
  console.log(`\nDrag of the selected element, ${MOVES} mouse moves, production build\n`)
  console.log('elements | task ms / move | script ms / move | layout+style ms / move | other elements touched')
  for (const count of COUNTS) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.goto(server.url)
    await page.waitForSelector('[data-testid="canvas-stage"]')
    for (let i = 0; i < count; i++) await page.getByTestId('toolbox-rectangle').click()

    const name = `Rectangle ${count}`
    const so = await stageOrigin(page)
    const start = await readElement(page, name)
    const centre = pointOf(start, so, 0, 0)

    // Count DOM changes on every canvas element except the one being dragged.
    await page.evaluate((draggedName) => {
      window.__otherTouched = 0
      new MutationObserver((records) => {
        for (const record of records) {
          if (record.target.getAttribute?.('aria-label') !== draggedName) window.__otherTouched++
        }
      }).observe(document.querySelector('[data-testid="canvas-stage"]'), { subtree: true, attributes: true, childList: true, characterData: true })
    }, name)

    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Performance.enable')
    const before = (await cdp.send('Performance.getMetrics')).metrics
    await dragFrom(page, centre, { x: centre.x + 240, y: centre.y + 120 }, MOVES)
    const after = (await cdp.send('Performance.getMetrics')).metrics

    const perMove = (key) => (((metric(after, key) - metric(before, key)) * 1000) / MOVES).toFixed(2)
    const touched = await page.evaluate(() => window.__otherTouched)
    const moved = await readElement(page, name)
    if (Math.abs(moved.x - (start.x + 240)) > 1) console.warn(`  (warning: element moved ${moved.x - start.x}px, expected 240)`)
    console.log(
      `${String(count).padStart(8)} | ${perMove('TaskDuration').padStart(14)} | ${perMove('ScriptDuration').padStart(16)} | ${(Number(perMove('LayoutDuration')) + Number(perMove('RecalcStyleDuration'))).toFixed(2).padStart(22)} | ${touched}`,
    )
    await page.close()
  }
} finally {
  await browser.close()
  server.stop()
}

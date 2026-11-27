/**
 * Shared helpers for the browser verification suites.
 *
 * These scripts drive the REAL app in a real browser (Microsoft Edge, via playwright-core,
 * which uses the Edge already installed and downloads nothing). They cover what unit tests
 * cannot: pixel geometry, real mouse gestures, focus and keyboard behaviour.
 *
 * Run them with:  npm run verify:browser
 */
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const OUTPUT_DIR = join(ROOT, 'scripts', 'browser-verify', 'output')

// ───────────────────────── dev server ─────────────────────────

/**
 * Starts `vite` on a fixed port, waits until it answers, and returns { url, stop }.
 * `command` is `vite` (dev server, the default) or `vite preview` (serves the production build in dist/).
 */
export async function startDevServer(port, command = 'dev') {
  const viteBin = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js')
  const url = `http://127.0.0.1:${port}/`
  let stderr = ''
  const args = command === 'preview' ? ['preview'] : []
  // Spawn node directly (not `npm`), so stopping the process stops the server, with no orphan.
  const child = spawn(process.execPath, [viteBin, ...args, '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  child.stderr.on('data', (chunk) => (stderr += chunk))
  let exited = false
  child.on('exit', () => (exited = true))

  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    if (exited) throw new Error(`Vite exited early (is port ${port} already in use?)\n${stderr}`)
    try {
      if ((await fetch(url)).ok) return { url, stop: () => child.kill() }
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  child.kill()
  throw new Error(`Vite did not start within 30s\n${stderr}`)
}

export async function launchBrowser() {
  const executablePath = process.env.EDGE_PATH
  const options = {
    headless: true,
    // Playwright hides scrollbars in headless mode by default. Real users see them, and they take
    // up space and receive pointer presses, so tests should run with them too.
    ignoreDefaultArgs: ['--hide-scrollbars'],
    ...(executablePath ? { executablePath } : { channel: 'msedge' }),
  }
  return chromium.launch(options)
}

// ───────────────────────── reporting ─────────────────────────

export function createReporter() {
  const results = []
  let suite = ''
  return {
    results,
    setSuite(name) {
      suite = name
      console.log(`\n== ${name}`)
    },
    check(name, ok, detail = '') {
      results.push({ suite, name, ok })
      console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `\n        -> ${detail}`}`)
    },
  }
}

export function ensureOutputDir() {
  mkdirSync(OUTPUT_DIR, { recursive: true })
}

// ───────────────────────── geometry maths ─────────────────────────

export const approx = (a, b, tolerance = 1.5) => Math.abs(a - b) <= tolerance
export const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y)

/** Smallest difference between two angles in degrees, in [-180, 180]. */
export function angleDiff(a, b) {
  return ((((a - b) % 360) + 540) % 360) - 180
}

/**
 * Where a point of an element is on the page.
 * (sx, sy) pick the point: -1 / 0 / +1 across the element, e.g. (-1,-1) top-left corner, (1,0) right edge middle.
 * Uses the data model's convention: translate(x, y) rotate(deg) about the element's centre.
 */
export function pointOf(el, stageOrigin, sx, sy) {
  const dx = (sx * el.w) / 2
  const dy = (sy * el.h) / 2
  const rad = (el.r * Math.PI) / 180
  return {
    x: stageOrigin.x + el.x + el.w / 2 + dx * Math.cos(rad) - dy * Math.sin(rad),
    y: stageOrigin.y + el.y + el.h / 2 + dx * Math.sin(rad) + dy * Math.cos(rad),
  }
}

// ───────────────────────── page helpers ─────────────────────────

export const canvasEl = (page, name) =>
  page.locator(`[data-testid^="canvas-element-"][aria-label="${name}"]`)

/** Reads an element's geometry back from the DOM (what the user actually sees), not from app state. */
export async function readElement(page, name) {
  return canvasEl(page, name).evaluate((node) => {
    const match = /translate\((-?[\d.e+-]+)px,\s*(-?[\d.e+-]+)px\)\s*rotate\((-?[\d.e+-]+)deg\)/.exec(node.style.transform)
    if (!match) return null
    return {
      x: Number(match[1]),
      y: Number(match[2]),
      r: Number(match[3]),
      w: parseFloat(node.style.width),
      h: parseFloat(node.style.height),
      opacity: Number(node.style.opacity),
    }
  })
}

export async function stageOrigin(page) {
  const box = await page.getByTestId('canvas-stage').boundingBox()
  return { x: box.x, y: box.y }
}

export async function readProps(page) {
  const out = {}
  for (const key of ['x', 'y', 'width', 'height', 'rotation', 'opacity']) {
    out[key] = await page.getByTestId(`prop-${key}`).inputValue()
  }
  return out
}

/** Types a value into a properties field and commits it with Enter. */
export async function setProp(page, key, text) {
  const input = page.getByTestId(`prop-${key}`)
  await input.fill(text)
  await input.press('Enter')
}

/** Adds an element from the toolbox and returns its layer name (e.g. "Rectangle 1"). */
export async function addElement(page, type) {
  await page.getByTestId(`toolbox-${type}`).click()
  return page.locator('[data-testid^="layer-"][data-selected="true"] span.truncate').first().innerText()
}

export async function handleCenter(page, direction) {
  const box = await page.locator(`.moveable-control.moveable-direction.moveable-${direction}`).first().boundingBox()
  if (!box) throw new Error(`Moveable handle "${direction}" not found`)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

export async function rotationHandleCenter(page) {
  const box = await page.locator('.moveable-control.moveable-rotation-control').first().boundingBox()
  if (!box) throw new Error('Moveable rotation handle not found')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** A real mouse drag from a page point, in several small steps like a human hand. */
export async function dragFrom(page, from, to, steps = 12) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps })
  await page.mouse.up()
}

export const noNaN = (el) => el && [el.x, el.y, el.w, el.h, el.r, el.opacity].every(Number.isFinite)

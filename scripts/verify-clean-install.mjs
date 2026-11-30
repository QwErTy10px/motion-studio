/**
 * Proves that the project installs and passes its checks the way CI does it, from scratch.
 *
 *   npm run verify:clean-install
 *
 * CI uses Node 22 with the npm that ships with it (npm 10), and runs `npm ci`. A machine with a newer
 * npm can write a lockfile that npm 10 rejects (ROADMAP TD-15), and `npm ci --dry-run` does not catch
 * everything a real install does. So this script:
 *
 *   1. copies the working tree (tracked files plus new, non-ignored ones, no node_modules) into a
 *      fresh temporary folder, so nothing already installed here can hide a problem;
 *   2. runs a REAL `npm ci` there with Node 22 and npm 10, fetched on demand by `npx`;
 *   3. runs typecheck, lint, unit tests and build in that clean install.
 *
 * It does not touch the real working tree. It needs network access and takes a minute or two.
 * Set KEEP_TEMP=1 to keep the temporary folder for inspection.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const NODE_AND_NPM = ['--yes', '-p', 'node@22', '-p', 'npm@10']

const files = spawnSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: ROOT, encoding: 'utf8' })
  .stdout.split('\0')
  .filter((file) => file !== '' && existsSync(join(ROOT, file)))

const temp = mkdtempSync(join(tmpdir(), 'motion-studio-clean-'))
console.log(`Copying ${files.length} files to ${temp}`)
for (const file of files) {
  mkdirSync(dirname(join(temp, file)), { recursive: true })
  cpSync(join(ROOT, file), join(temp, file))
}

/** Runs a command in the temporary copy using Node 22 and npm 10. Returns true on success. */
function run(label, args) {
  console.log(`\n== ${label}`)
  const result = spawnSync('npx', [...NODE_AND_NPM, ...args], { cwd: temp, stdio: 'inherit', shell: true })
  return result.status === 0
}

let ok = run('node and npm versions', ['node', '-e', '"console.log(`node ${process.version}`)"']) && run('npm version', ['npm', '-v'])
ok = ok && run('npm ci (a real clean install)', ['npm', 'ci'])
for (const step of ['typecheck', 'lint', 'test', 'build']) ok = ok && run(`npm run ${step}`, ['npm', 'run', step])

if (!process.env.KEEP_TEMP) rmSync(temp, { recursive: true, force: true })
console.log(ok ? '\nClean install and all checks passed (Node 22, npm 10).' : '\nClean install FAILED (see above).')
process.exit(ok ? 0 : 1)

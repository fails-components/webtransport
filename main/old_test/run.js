import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(scriptDir, '..', '..')

try {
  process.loadEnvFile?.(path.join(rootDir, '.env.local'))
} catch (/** @type {any} */ err) {
  if (err?.code !== 'ENOENT') throw err
}

const rawNodeBin = process.env.NODE_BIN
const nodeBin = rawNodeBin
  ? rawNodeBin.includes('/') || rawNodeBin.includes('\\')
    ? path.resolve(rootDir, rawNodeBin)
    : rawNodeBin
  : process.execPath

const extraNodeFlags = (process.env.NODE_EXTRA_FLAGS || '')
  .split(/\s+/)
  .filter(Boolean)

const result = spawnSync(
  nodeBin,
  [
    ...extraNodeFlags,
    path.join(scriptDir, 'test.js'),
    ...process.argv.slice(2)
  ],
  { stdio: 'inherit' }
)

if (result.error) throw result.error
process.exit(result.status ?? 1)

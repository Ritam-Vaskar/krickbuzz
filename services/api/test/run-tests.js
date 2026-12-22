import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import './setup-env.js'

const testDir = path.dirname(fileURLToPath(import.meta.url))
const apiRoot = path.resolve(testDir, '..')

function run(command, args) {
  return spawnSync(command, args, {
    cwd: apiRoot,
    env: process.env,
    stdio: 'inherit',
  })
}

const migrate = run('npx', ['--no-install', 'prisma', 'migrate', 'deploy'])
if (migrate.status !== 0) {
  process.exit(migrate.status ?? 1)
}

const testFiles = readdirSync(testDir)
  .filter((name) => name.endsWith('.test.js'))
  .sort()
  .map((name) => path.join('test', name))

const result = run(process.execPath, ['--test', '--test-concurrency=1', ...testFiles])
process.exit(result.status ?? 1)

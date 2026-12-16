#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

function findTests(dir) {
  const results = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) results.push(...findTests(full))
    else if (entry.isFile() && /\.test\.[cm]?[jt]sx?$/.test(entry.name)) results.push(full)
  }
  return results.sort()
}

const root = resolve(import.meta.dirname, '..')
const files = findTests(join(root, 'src'))
if (!files.length) {
  console.error('No test files found under src/')
  process.exit(1)
}

const loader = join(root, 'scripts', 'test-loader.mjs')
const result = spawnSync(
  process.execPath,
  ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--import', loader, '--test', ...files],
  {
    cwd: root,
    stdio: 'inherit'
  }
)
process.exit(result.status ?? 1)

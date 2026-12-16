// Lightweight Node ESM hooks for running `orca/testing` plugin unit tests offline without
// requiring the desktop Electron bundle's test register file.
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ORCA_TESTING_SOURCE = `
import assert from 'node:assert/strict'
import { after, afterEach, before, beforeEach, describe, it, test } from 'node:test'
export { after, afterEach, assert, before, beforeEach, describe, it, test }
`

const ORCA_TESTING_URL = `data:text/javascript;base64,${Buffer.from(ORCA_TESTING_SOURCE).toString('base64')}`

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'orca/testing') {
      return { url: ORCA_TESTING_URL, shortCircuit: true }
    }
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
      try {
        return nextResolve(specifier, context)
      } catch (err) {
        if (!/\.(?:[cm]?[jt]sx?|json)$/.test(specifier)) {
          const base = new URL(specifier, context.parentURL)
          for (const ext of ['.ts', '.tsx', '.mts', '.mjs', '.js']) {
            const candidate = fileURLToPath(`${base.href}${ext}`)
            if (existsSync(candidate)) {
              return { url: pathToFileURL(candidate).href, shortCircuit: true }
            }
          }
        }
        throw err
      }
    }
    return nextResolve(specifier, context)
  }
})

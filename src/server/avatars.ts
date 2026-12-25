// Each bot's mascot, as Orca's own bot list draws it. A bot's folder holds `bot.json` with
// `"avatar": "mascot:N1"` (or `"upload:<id>"`), and the Orca app ships the mascot drawings; both are
// read from disk so the panel gets data URLs without touching the network. Oversized uploads are
// skipped before reading so IPC responses stay well below Orca's 1 MiB cap.
import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, win32 } from 'node:path'
import { MAX_AVATAR_DATA_URL_BYTES, MAX_TOTAL_AVATARS_BYTES, trimAvatars } from '../payload.ts'
import { readEnv } from './exec.ts'

const BOTS_DIR = join(homedir(), '.orca', 'bots')
const MASCOT = /^mascot:([A-Z]\d)$/
/** Raw file-size ceiling before base64 encoding (~4/3 expansion -> stays <= MAX_AVATAR_DATA_URL_BYTES). */
export const MAX_UPLOAD_RAW_BYTES = Math.floor((MAX_AVATAR_DATA_URL_BYTES * 3) / 4) - 64

export type AssetDirsOptions = {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  execPath?: string
}

/** The folders Orca's mascot drawings ship in. On Windows the worker runs from the install it is part of, so that
 *  install is tried first, then the per-user and system-wide defaults; elsewhere the two macOS app bundles remain. */
export function appAssetDirs(options: AssetDirsOptions = {}): string[] {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const execPath = options.execPath ?? process.execPath
  if (platform === 'win32') {
    const assets = ['resources', 'app.asar.unpacked', 'out', 'renderer', 'assets']
    const localAppData = readEnv(env, 'LOCALAPPDATA', platform)
    const programFiles = readEnv(env, 'ProgramFiles', platform)
    return [
      execPath ? win32.join(win32.dirname(execPath), ...assets) : '',
      localAppData ? win32.join(localAppData, 'Programs', 'orca', ...assets) : '',
      programFiles ? win32.join(programFiles, 'orca', ...assets) : ''
    ].filter(Boolean)
  }
  return ['/Applications/Orca.app', join(homedir(), 'Applications', 'Orca.app')].map((app) =>
    join(app, 'Contents/Resources/app.asar.unpacked/out/renderer/assets')
  )
}

const APP_ASSETS = appAssetDirs()

/** The mascot id each bot named in its folder wears, keyed by bot name. */
export async function mascotsByBot(botsDir = BOTS_DIR): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  const folders = await readdir(botsDir).catch(() => [] as string[])
  await Promise.all(
    folders.map(async (folder) => {
      try {
        const bot = JSON.parse(await readFile(join(botsDir, folder, 'bot.json'), 'utf8')) as {
          name?: unknown
          avatar?: unknown
        }
        const mascot = typeof bot.avatar === 'string' ? MASCOT.exec(bot.avatar)?.[1] : undefined
        if (typeof bot.name === 'string' && mascot) found.set(bot.name, mascot)
      } catch {
        // a folder without a readable bot.json is not a bot
      }
    })
  )
  return found
}

const UPLOAD = /^upload:/
const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif'
}

const uploadCache = new Map<string, { mtimeMs: number; size: number; dataUrl: string }>()

async function readUploadAvatar(folderPath: string, maxRawBytes = MAX_UPLOAD_RAW_BYTES): Promise<string | null> {
  const files = await readdir(folderPath)
  const file = files.find((f) => /^avatar\.[a-z]+$/i.test(f) && IMAGE_TYPES[f.split('.')[1]!.toLowerCase()])
  if (!file) return null
  const fullPath = join(folderPath, file)
  const info = await stat(fullPath)
  if (!info.isFile() || info.size <= 0 || info.size > maxRawBytes) return null
  const cached = uploadCache.get(fullPath)
  if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size) return cached.dataUrl
  const data = await readFile(fullPath)
  if (data.byteLength > maxRawBytes) return null
  const dataUrl = `data:${IMAGE_TYPES[file.split('.')[1]!.toLowerCase()]};base64,${data.toString('base64')}`
  uploadCache.set(fullPath, { mtimeMs: info.mtimeMs, size: info.size, dataUrl })
  return dataUrl
}

/** The picture each bot whose `bot.json` says `"avatar": "upload:<id>"` keeps beside it as `avatar.<ext>`,
 *  as a data URL keyed by bot name. Oversized uploads are skipped so panel IPC payloads stay small. */
export async function uploadsByBot(
  botsDir = BOTS_DIR,
  maxRawBytes = MAX_UPLOAD_RAW_BYTES
): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  const folders = await readdir(botsDir).catch(() => [] as string[])
  await Promise.all(
    folders.map(async (folder) => {
      try {
        const bot = JSON.parse(await readFile(join(botsDir, folder, 'bot.json'), 'utf8')) as {
          name?: unknown
          avatar?: unknown
        }
        if (typeof bot.name !== 'string' || typeof bot.avatar !== 'string' || !UPLOAD.test(bot.avatar)) return
        const dataUrl = await readUploadAvatar(join(botsDir, folder), maxRawBytes)
        if (dataUrl) found.set(bot.name, dataUrl)
      } catch {
        // a folder without a readable bot.json or picture gets no upload
      }
    })
  )
  return found
}

/** `N1-<hash>.svg` in Orca's renderer assets: the tile with its background, as the bot list shows it. */
export function mascotFile(files: readonly string[], mascot: string): string | undefined {
  return files.find((file) => new RegExp(`^${mascot}-[A-Za-z0-9_-]+\\.svg$`).test(file))
}

const mascotCache = new Map<string, string>()

/**
 * Each named bot's mascot or bounded uploaded avatar as a data URL. A bot whose folder is not on
 * this computer (one of a paired server), whose uploaded image exceeds the size budget, or an app
 * whose drawings are elsewhere gets none: the panel draws its initial, never an error.
 */
export async function botAvatars(
  names: readonly string[],
  botsDir = BOTS_DIR,
  appAssets: readonly string[] = APP_ASSETS,
  maxRawBytes = MAX_UPLOAD_RAW_BYTES
): Promise<Record<string, string>> {
  const wanted = new Set(names)
  if (!wanted.size) return {}

  const uploads = new Map<string, string>()
  const mascots = new Map<string, string>()
  const folders = await readdir(botsDir).catch(() => [] as string[])
  await Promise.all(
    folders.map(async (folder) => {
      try {
        const folderPath = join(botsDir, folder)
        const bot = JSON.parse(await readFile(join(folderPath, 'bot.json'), 'utf8')) as {
          name?: unknown
          avatar?: unknown
        }
        if (typeof bot.name !== 'string' || !wanted.has(bot.name) || typeof bot.avatar !== 'string') return
        if (UPLOAD.test(bot.avatar)) {
          const dataUrl = await readUploadAvatar(folderPath, maxRawBytes)
          if (dataUrl) uploads.set(bot.name, dataUrl)
          return
        }
        const mascot = MASCOT.exec(bot.avatar)?.[1]
        if (mascot) mascots.set(bot.name, mascot)
      } catch {
        // a folder without a readable bot.json is not a bot
      }
    })
  )

  const avatars: Record<string, string> = {}
  for (const name of names) {
    const src = uploads.get(name)
    if (src) avatars[name] = src
  }
  if (!mascots.size) return trimAvatars(avatars, MAX_AVATAR_DATA_URL_BYTES, MAX_TOTAL_AVATARS_BYTES)

  for (const dir of appAssets) {
    const files = await readdir(dir).catch(() => null)
    if (!files) continue
    for (const name of names) {
      if (avatars[name]) continue
      const mascot = mascots.get(name)
      const file = mascot && mascotFile(files, mascot)
      if (!file) continue
      const cacheKey = join(dir, file)
      if (!mascotCache.has(cacheKey)) {
        const svg = await readFile(cacheKey).catch(() => null)
        if (!svg || svg.byteLength > maxRawBytes) continue
        mascotCache.set(cacheKey, `data:image/svg+xml;base64,${svg.toString('base64')}`)
      }
      const cached = mascotCache.get(cacheKey)
      if (cached) avatars[name] = cached
    }
    break
  }
  return trimAvatars(avatars, MAX_AVATAR_DATA_URL_BYTES, MAX_TOTAL_AVATARS_BYTES)
}

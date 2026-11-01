import { isTauriRuntime } from '@/lib/connection'

const GITHUB_REPO = 'Moyuin-aka/Mileage'
const RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases`

export interface UpdateInfo {
  current: string
  latest: string
  hasUpdate: boolean
  releaseUrl: string
  /**
   * True when the app can install the update itself (Tauri desktop). The
   * browser build can only point at the release page.
   */
  canInstall: boolean
}

export interface InstallProgress {
  downloaded: number
  total: number | null
}

/** Minimal shape of the handle the updater plugin returns from check(). */
interface UpdateHandle {
  version: string
  currentVersion: string
  downloadAndInstall: (onEvent: (event: UpdateEvent) => void) => Promise<void>
}

type UpdateEvent =
  | { event: 'Started'; data: { contentLength?: number } }
  | { event: 'Progress'; data: { chunkLength: number } }
  | { event: 'Finished' }

/**
 * The handle from the last check(). Kept at module scope because installing has
 * to run on the same object — there is no way to download by version alone.
 */
let pendingHandle: UpdateHandle | null = null

export async function checkForUpdates(): Promise<UpdateInfo> {
  if (isTauriRuntime()) {
    try {
      return await checkDesktop()
    } catch {
      // Updater endpoint unreachable (offline, or a release without an updater
      // manifest): fall back to the API so the user still learns about the
      // version, they just have to download it manually.
      return await checkWeb()
    }
  }
  return checkWeb()
}

async function checkDesktop(): Promise<UpdateInfo> {
  const { check } = await import('@tauri-apps/plugin-updater')
  const update = await check()

  if (!update) {
    pendingHandle = null
    return {
      current: __APP_VERSION__,
      latest: __APP_VERSION__,
      hasUpdate: false,
      releaseUrl: RELEASES_URL,
      canInstall: true,
    }
  }

  pendingHandle = update as unknown as UpdateHandle
  return {
    current: update.currentVersion,
    latest: update.version,
    hasUpdate: true,
    releaseUrl: `${RELEASES_URL}/tag/v${update.version}`,
    canInstall: true,
  }
}

async function checkWeb(): Promise<UpdateInfo> {
  const current = __APP_VERSION__
  const res = await fetch(
    `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`,
    { headers: { Accept: 'application/vnd.github+json' } },
  )
  if (!res.ok) throw new Error(`GitHub API ${res.status}`)

  const data = await res.json() as { tag_name: string; html_url: string }
  const latest = data.tag_name.replace(/^(mileage-v|app-v|v)/, '')

  return {
    current,
    latest,
    hasUpdate: compareVersions(latest, current) > 0,
    releaseUrl: data.html_url,
    canInstall: false,
  }
}

/**
 * Download and install the update found by the last check(), then relaunch.
 *
 * Only callable in the desktop client; on success the process restarts and this
 * never returns.
 */
export async function installPendingUpdate(
  onProgress?: (progress: InstallProgress) => void,
): Promise<void> {
  if (!pendingHandle) throw new Error('No update available to install')

  let downloaded = 0
  let total: number | null = null

  await pendingHandle.downloadAndInstall(event => {
    if (event.event === 'Started') {
      total = event.data.contentLength ?? null
      onProgress?.({ downloaded, total })
    } else if (event.event === 'Progress') {
      downloaded += event.data.chunkLength
      onProgress?.({ downloaded, total })
    }
  })

  const { relaunch } = await import('@tauri-apps/plugin-process')
  await relaunch()
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) > (pb[i] ?? 0)) return 1
    if ((pa[i] ?? 0) < (pb[i] ?? 0)) return -1
  }
  return 0
}

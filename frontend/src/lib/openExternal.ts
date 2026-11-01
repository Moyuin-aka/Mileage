import { isTauriRuntime } from '@/lib/connection'

export type OpenResult = 'opened' | 'copied' | 'failed'

/**
 * Open a URL outside the app.
 *
 * The Tauri webview blocks `window.open` by default — no new window, no
 * hand-off to the system browser — so the desktop client needs the opener
 * plugin. In a plain browser `window.open` still works. If neither path
 * succeeds we copy the link so the user is not left with a dead button.
 */
export async function openExternal(url: string): Promise<OpenResult> {
  if (isTauriRuntime()) {
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener')
      await openUrl(url)
      return 'opened'
    } catch {
      // fall through to the clipboard
    }
  } else {
    const opened = window.open(url, '_blank', 'noopener,noreferrer')
    if (opened) return 'opened'
  }

  try {
    await navigator.clipboard.writeText(url)
    return 'copied'
  } catch {
    return 'failed'
  }
}

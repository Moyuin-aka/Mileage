import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import App from './App'
import { LanguageProvider } from './i18n'
import { ThemeProvider } from './theme'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <LanguageProvider>
        <App />
      </LanguageProvider>
    </ThemeProvider>
  </StrictMode>,
)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const registerWorker = () => {
    // Some CDNs retain /sw.js despite a browser hard refresh. Key registration
    // to the actual hashed JS + CSS so both code-only and style-only releases
    // install fresh precaches, without build timestamps or environment secrets.
    const assets = Array.from(document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>(
      'script[type="module"][src],link[rel="stylesheet"][href]',
    )).map(element => element instanceof HTMLScriptElement ? element.src : element.href)
      .filter(asset => new URL(asset).origin === location.origin && new URL(asset).pathname.startsWith('/assets/'))
      .sort().join('|')
    void navigator.serviceWorker.register(`/sw.js?assets=${encodeURIComponent(assets)}`, {
      scope: '/',
      updateViaCache: 'none',
    }).catch(error => console.warn('PWA update registration failed', error))
  }
  if (document.readyState === 'complete') registerWorker()
  else window.addEventListener('load', registerWorker, { once: true })
}

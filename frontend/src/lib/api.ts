import {
  CostTrendPoint,
  DashboardStats,
  ExpenseFormData,
  FxConversionInput,
  FxConversionResult,
  Item,
  ItemExpense,
  ItemFormData,
  ItemWithStats,
  OcrParseResult,
  ItemRelations,
  RelationGroup,
} from '@/types'
import { getAuthToken, logout } from '@/lib/auth'
import { getRuntimeApiBaseUrl } from '@/lib/connection'
import { translations, type TranslationKey } from '@/i18n/translations'

// Keep aligned with backend OCR_MAX_UPLOAD_BYTES; nginx allows multipart headroom.
const OCR_MAX_UPLOAD_BYTES = 8 * 1024 * 1024

function message(key: TranslationKey) {
  let lang: 'zh' | 'en' = 'zh'
  try { if (localStorage.getItem('mileage_lang') === 'en') lang = 'en' } catch {}
  return translations[lang][key]
}

async function responseError(res: Response) {
  if (res.status === 413) return message('api.uploadTooLarge')
  // Never show a proxy HTML page, script, stack trace or arbitrary response text.
  if (res.status < 500 && res.headers.get('Content-Type')?.includes('application/json')) {
    const data: unknown = await res.json().catch(() => null)
    if (data && typeof data === 'object') {
      const body = data as { error?: unknown; issues?: unknown }
      const parts = Array.isArray(body.issues) ? body.issues : [body.error]
      const safe = parts.filter((part): part is string =>
        typeof part === 'string' && part.length > 0 && part.length <= 300 && !/[<>\r\n]/.test(part))
      if (safe.length) return safe.slice(0, 3).join('; ')
    }
  }
  return message(res.status === 401 ? 'api.unauthorized' :
    res.status >= 500 ? 'api.serviceUnavailable' : 'api.requestFailed')
}


function headers(): HeadersInit {
  const token = getAuthToken()
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  }
}

function authHeader(): HeadersInit {
  const token = getAuthToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData = init?.body instanceof FormData
  const requestHeaders = isFormData
    ? { ...authHeader(), ...init?.headers }
    : { ...headers(), ...init?.headers }

  const res = await fetch(`${getRuntimeApiBaseUrl()}${path}`, {
    ...init,
    headers: requestHeaders,
  })
  if (!res.ok) {
    if (res.status === 401) {
      logout()
    }
    throw new Error(`API ${res.status}: ${await responseError(res)}`)
  }
  // 204 No Content
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

export const api = {
  // ── Auth ──────────────────────────────────────────────────────────────────
  login: (password: string) =>
    request<{ token: string; expires_at: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  getSession: () =>
    request<{ ok: boolean }>('/api/auth/session'),

  // ── Asset relations ───────────────────────────────────────────────────────
  getRelations: (id: string) => request<ItemRelations>(`/api/items/${id}/relations`),
  listRelations: () => request<{ groups: RelationGroup[] }>('/api/relations'),
  setParent: (id: string, parentId: string | null) =>
    request<void>(`/api/items/${id}/parent`, {
      method: 'PUT',
      body: JSON.stringify({ parent_id: parentId }),
    }),
  listLinkable: (forId: string, search?: string) => {
    const params = new URLSearchParams({ for: forId })
    if (search?.trim()) params.set('search', search.trim())
    return request<Item[]>(`/api/items/linkable?${params.toString()}`)
  },
  listParentCandidates: (forId: string, search?: string) => {
    const params = new URLSearchParams({ for: forId })
    if (search?.trim()) params.set('search', search.trim())
    return request<Item[]>(`/api/items/parent-candidates?${params.toString()}`)
  },

  // ── Items ─────────────────────────────────────────────────────────────────
  getItems: (status?: string) =>
    request<Item[]>(`/api/items${status ? `?status=${status}` : ''}`),

  getItem: (id: string) =>
    request<ItemWithStats>(`/api/items/${id}`),

  createItem: (data: ItemFormData) =>
    request<Item>('/api/items', { method: 'POST', body: JSON.stringify(data) }),

  updateItem: (id: string, data: Partial<ItemFormData>) =>
    request<Item>(`/api/items/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  deleteItem: (id: string) =>
    request<void>(`/api/items/${id}`, { method: 'DELETE' }),

  retireItem: (id: string, retired_at: string) =>
    request<Item>(`/api/items/${id}/retire`, {
      method: 'PATCH',
      body: JSON.stringify({ retired_at }),
    }),

  sellItem: (id: string, sold_price: number) =>
    request<Item>(`/api/items/${id}/sell`, {
      method: 'PATCH',
      body: JSON.stringify({ sold_price }),
    }),

  getExpenses: (id: string) =>
    request<ItemExpense[]>(`/api/items/${id}/expenses`),

  createExpense: (id: string, data: ExpenseFormData) =>
    request<ItemExpense>(`/api/items/${id}/expenses`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  deleteExpense: (id: string, expenseId: string) =>
    request<void>(`/api/items/${id}/expenses/${expenseId}`, { method: 'DELETE' }),

  // ── Stats ──────────────────────────────────────────────────────────────────
  getDashboard: () =>
    request<DashboardStats>('/api/stats/dashboard'),

  getCostTrend: (id: string) =>
    request<CostTrendPoint[]>(`/api/stats/cost-trend/${id}`),

  // ── OCR ───────────────────────────────────────────────────────────────────
  parseOcr: async (file: File) => {
    if (file.size > OCR_MAX_UPLOAD_BYTES) {
      throw new Error(message('api.uploadTooLarge'))
    }
    const form = new FormData()
    form.append('image', file)
    return request<OcrParseResult>('/api/ocr/parse', {
      method: 'POST',
      body: form,
      headers: authHeader(),
    })
  },

  // ── FX ────────────────────────────────────────────────────────────────────
  convertFx: (data: FxConversionInput) =>
    request<FxConversionResult>('/api/fx/convert', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
}

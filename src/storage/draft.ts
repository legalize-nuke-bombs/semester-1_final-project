import type { BookingFormValues } from '../models/types'

export type BookingDraft = BookingFormValues

export interface DraftLoadResult {
  value: BookingDraft | null
  error: string | null
}

export const DRAFT_STORAGE_KEY = 'na-odnu-sessiyu:booking-draft:v1:defense'

export function loadDraft(): DraftLoadResult {
  let raw: string | null

  try {
    raw = window.localStorage.getItem(DRAFT_STORAGE_KEY)
  } catch {
    return { value: null, error: storageUnavailable('прочитать черновик') }
  }

  if (raw === null) return { value: null, error: null }

  try {
    const value: unknown = JSON.parse(raw)
    if (!isBookingDraft(value)) {
      return { value: null, error: 'Сохранённый черновик повреждён и не был восстановлен.' }
    }

    return { value, error: null }
  } catch {
    return { value: null, error: 'Сохранённый черновик повреждён и не был восстановлен.' }
  }
}

export function saveDraft(draft: BookingDraft): string | null {
  try {
    window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft))
    return null
  } catch {
    return storageUnavailable('сохранить черновик')
  }
}

export function clearDraft(): string | null {
  try {
    window.localStorage.removeItem(DRAFT_STORAGE_KEY)
    return null
  } catch {
    return storageUnavailable('удалить черновик')
  }
}

function isBookingDraft(value: unknown): value is BookingDraft {
  if (!isRecord(value)) return false

  return (
    typeof value.itemId === 'string' &&
    typeof value.name === 'string' &&
    typeof value.email === 'string' &&
    typeof value.quantity === 'string' &&
    typeof value.comment === 'string'
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function storageUnavailable(action: string): string {
  return `Локальное хранилище недоступно: не удалось ${action}.`
}

import { isCategory } from '../models/types'
import type { Category } from '../models/types'

export type FilterCategory = 'all' | Category

export interface Filters {
  search: string
  category: FilterCategory
}

export interface FiltersLoadResult {
  value: Filters
  error: string | null
}

export const FILTERS_STORAGE_KEY = 'na-odnu-sessiyu:catalog-filters:v1'

export const DEFAULT_FILTERS: Filters = { search: '', category: 'all' }

export function loadFilters(): FiltersLoadResult {
  let raw: string | null

  try {
    raw = window.sessionStorage.getItem(FILTERS_STORAGE_KEY)
  } catch {
    return { value: { ...DEFAULT_FILTERS }, error: storageUnavailable('прочитать фильтры') }
  }

  if (raw === null) return { value: { ...DEFAULT_FILTERS }, error: null }

  try {
    const value: unknown = JSON.parse(raw)
    if (!isFilters(value)) {
      return {
        value: { ...DEFAULT_FILTERS },
        error: 'Сохранённые фильтры повреждены. Используются настройки по умолчанию.',
      }
    }

    return { value, error: null }
  } catch {
    return {
      value: { ...DEFAULT_FILTERS },
      error: 'Сохранённые фильтры повреждены. Используются настройки по умолчанию.',
    }
  }
}

export function saveFilters(filters: Filters): string | null {
  try {
    window.sessionStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify(filters))
    return null
  } catch {
    return storageUnavailable('сохранить фильтры')
  }
}

function isFilters(value: unknown): value is Filters {
  if (!isRecord(value)) return false

  return (
    typeof value.search === 'string' && (value.category === 'all' || isCategory(value.category))
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function storageUnavailable(action: string): string {
  return `Хранилище сессии недоступно: не удалось ${action}.`
}

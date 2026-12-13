import { isCategory } from '../models/types'
import type { Booking, BookingInput, Item } from '../models/types'

export type ApiErrorKind = 'http' | 'network' | 'malformed'

export class ApiError extends Error {
  readonly kind: ApiErrorKind
  readonly status: number | undefined
  readonly code: string | undefined

  constructor(
    kind: ApiErrorKind,
    message: string,
    options: { status?: number; code?: string } = {},
  ) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
    this.status = options.status
    this.code = options.code
  }
}

type Guard<T> = (value: unknown) => value is T

export async function getItems(): Promise<Item[]> {
  return request<Item[]>('/api/items', { method: 'GET' }, isItemArray)
}

export async function getBookings(): Promise<Booking[]> {
  return request<Booking[]>('/api/bookings', { method: 'GET' }, isBookingArray)
}

export async function createBooking(input: BookingInput): Promise<Booking> {
  return request<Booking>(
    '/api/bookings',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
    isBooking,
  )
}

export async function cancelBooking(id: string): Promise<Booking> {
  return request<Booking>(
    `/api/bookings/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'cancelled' }),
    },
    isBooking,
  )
}

export async function request<T>(path: string, init: RequestInit, guard: Guard<T>): Promise<T> {
  let response: Response

  try {
    response = await fetch(path, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...init.headers,
      },
    })
  } catch {
    throw new ApiError('network', 'Сервер недоступен. Проверьте соединение с сетью.')
  }

  let body: unknown
  let parsed = true

  try {
    body = await response.json()
  } catch {
    parsed = false
  }

  if (!response.ok) {
    const error = parsed ? readApiError(body) : null
    throw new ApiError(
      'http',
      error?.message ?? `Запрос завершился с ошибкой HTTP ${response.status}.`,
      {
        status: response.status,
        code: error?.code,
      },
    )
  }

  if (!parsed || !guard(body)) {
    throw new ApiError('malformed', 'Сервер вернул данные в неожиданном формате.')
  }

  return body
}

export function isItem(value: unknown): value is Item {
  if (!isRecord(value)) return false

  return (
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    isCategory(value.category) &&
    typeof value.description === 'string' &&
    typeof value.feature === 'string' &&
    isNonNegativeInteger(value.capacity) &&
    value.capacity > 0 &&
    isNonNegativeInteger(value.remaining) &&
    value.remaining <= value.capacity
  )
}

export function isBooking(value: unknown): value is Booking {
  if (!isRecord(value)) return false

  return (
    typeof value.id === 'string' &&
    typeof value.itemId === 'string' &&
    typeof value.name === 'string' &&
    typeof value.email === 'string' &&
    isPositiveInteger(value.quantity) &&
    typeof value.comment === 'string' &&
    (value.status === 'active' || value.status === 'cancelled') &&
    typeof value.createdAt === 'string'
  )
}

function isItemArray(value: unknown): value is Item[] {
  return Array.isArray(value) && value.every(isItem)
}

function isBookingArray(value: unknown): value is Booking[] {
  return Array.isArray(value) && value.every(isBooking)
}

function readApiError(value: unknown): { code: string; message: string } | null {
  if (!isRecord(value) || !isRecord(value.error)) return null
  if (typeof value.error.code !== 'string' || typeof value.error.message !== 'string') {
    return null
  }

  return { code: value.error.code, message: value.error.message }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isPositiveInteger(value: unknown): value is number {
  return isNonNegativeInteger(value) && value > 0
}

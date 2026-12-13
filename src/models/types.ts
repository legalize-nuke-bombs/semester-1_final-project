export type Category = 'desks' | 'rooms' | 'booths'

export type BookingStatus = 'active' | 'cancelled'

export interface Item {
  id: string
  title: string
  category: Category
  description: string
  feature: string
  capacity: number
  remaining: number
}

export interface Booking {
  id: string
  itemId: string
  name: string
  email: string
  quantity: number
  comment: string
  status: BookingStatus
  createdAt: string
}

export type BookingInput = Omit<Booking, 'id' | 'status' | 'createdAt'>

export type BookingField = keyof BookingInput

export type BookingFormValues = Record<BookingField, string>

export const CATEGORY_LABELS: Record<Category, string> = {
  desks: 'Рабочие места',
  rooms: 'Переговорные',
  booths: 'Кабинки',
}

export function isCategory(value: unknown): value is Category {
  return value === 'desks' || value === 'rooms' || value === 'booths'
}

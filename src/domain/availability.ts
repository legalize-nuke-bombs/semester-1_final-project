import type { Booking, Item } from '../models/types'

export function calculateRemaining(
  item: Pick<Item, 'id' | 'capacity'>,
  bookings: readonly Booking[],
): number {
  const reserved = bookings.reduce(
    (total, booking) =>
      booking.itemId === item.id && booking.status === 'active' ? total + booking.quantity : total,
    0,
  )
  return item.capacity - reserved
}

export function hasAvailability(item: Item): boolean {
  return item.remaining > 0
}

export function canBookQuantity(item: Item, quantity: number): boolean {
  return Number.isInteger(quantity) && quantity >= 1 && quantity <= 5 && quantity <= item.remaining
}

export function formatAvailability(item: Item): string {
  return `Свободно ${item.remaining} из ${item.capacity}`
}

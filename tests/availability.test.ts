import { describe, expect, it } from 'vitest'
import { calculateRemaining, canBookQuantity } from '../src/domain/availability'
import type { Booking, Item } from '../src/models/types'

function makeItem(overrides: Partial<Item> = {}): Item {
  return {
    id: 'item-a',
    title: 'Стол у окна',
    category: 'desks',
    description: 'Светлое рабочее место для проверки расчёта остатка.',
    feature: 'Окно',
    capacity: 5,
    remaining: 5,
    ...overrides,
  }
}

function makeBooking(overrides: Partial<Booking> = {}): Booking {
  return {
    id: 'booking-1',
    itemId: 'item-a',
    name: 'Проверка',
    email: 'check@example.com',
    quantity: 1,
    comment: '',
    status: 'active',
    createdAt: '2026-12-13T12:00:00.000Z',
    ...overrides,
  }
}

describe('calculateRemaining', () => {
  it('returns capacity when there are no bookings', () => {
    expect(calculateRemaining(makeItem(), [])).toBe(5)
  })

  it('counts only active bookings of the requested item without mutating input', () => {
    const bookings = [
      makeBooking({ id: 'a1', quantity: 4 }),
      makeBooking({ id: 'a2', quantity: 1 }),
      makeBooking({ id: 'cancelled', quantity: 3, status: 'cancelled' }),
      makeBooking({ id: 'foreign', itemId: 'item-b', quantity: 3 }),
    ]
    const snapshot = bookings.map((booking) => ({ ...booking }))

    expect(calculateRemaining(makeItem(), bookings)).toBe(0)
    expect(bookings).toEqual(snapshot)
  })
})

describe('canBookQuantity', () => {
  it.each([1, 5])('accepts %i when enough capacity remains', (quantity) => {
    expect(canBookQuantity(makeItem(), quantity)).toBe(true)
  })

  it.each([0, 2.5, 6])('rejects invalid quantity %i', (quantity) => {
    expect(canBookQuantity(makeItem({ capacity: 8, remaining: 8 }), quantity)).toBe(false)
  })

  it('accepts exact remaining and rejects excess or zero remaining', () => {
    expect(canBookQuantity(makeItem({ remaining: 2 }), 2)).toBe(true)
    expect(canBookQuantity(makeItem({ remaining: 2 }), 3)).toBe(false)
    expect(canBookQuantity(makeItem({ remaining: 0 }), 1)).toBe(false)
  })
})

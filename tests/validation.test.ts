import { describe, expect, it } from 'vitest'
import { validateBooking, valuesFromFormData } from '../src/domain/validation'
import type { BookingFormValues } from '../src/models/types'

function validValues(overrides: Partial<BookingFormValues> = {}): BookingFormValues {
  return {
    itemId: 'item-a',
    name: 'Никита',
    email: 'nikita@example.com',
    quantity: '2',
    comment: '',
    ...overrides,
  }
}

describe('validateBooking', () => {
  it('trims allowed values and converts quantity after checking its string', () => {
    const result = validateBooking(
      validValues({
        itemId: ' item-a ',
        name: ' Никита ',
        email: ' nikita@example.com ',
        quantity: ' 2 ',
        comment: '  оставить как есть  ',
      }),
    )

    expect(result.errors).toEqual({})
    expect(result.data).toEqual({
      itemId: 'item-a',
      name: 'Никита',
      email: 'nikita@example.com',
      quantity: 2,
      comment: '  оставить как есть  ',
    })
  })

  it.each(['', '0', '2.5', '6'])(
    'rejects quantity %j without converting it to a valid number',
    (quantity) => {
      const result = validateBooking(validValues({ quantity }))
      expect(result.data).toBeNull()
      expect(result.errors.quantity).toBeTypeOf('string')
    },
  )

  it('rejects blank name, invalid email and missing selection', () => {
    const result = validateBooking(validValues({ itemId: '', name: '  ', email: 'broken' }))
    expect(result.data).toBeNull()
    expect(result.errors.itemId).toBeTypeOf('string')
    expect(result.errors.name).toBeTypeOf('string')
    expect(result.errors.email).toBeTypeOf('string')
  })

  it('accepts boundary quantities 1 and 5 and rejects a long comment', () => {
    expect(validateBooking(validValues({ quantity: '1' })).data?.quantity).toBe(1)
    expect(validateBooking(validValues({ quantity: '5' })).data?.quantity).toBe(5)
    expect(validateBooking(validValues({ comment: 'x'.repeat(201) })).data).toBeNull()
  })
})

describe('valuesFromFormData', () => {
  it('reads strings and turns missing or non-string values into empty strings', () => {
    const formData = new FormData()
    formData.set('name', 'Никита')
    formData.set('quantity', ' 2 ')

    expect(valuesFromFormData(formData)).toEqual({
      itemId: '',
      name: 'Никита',
      email: '',
      quantity: ' 2 ',
      comment: '',
    })
  })
})

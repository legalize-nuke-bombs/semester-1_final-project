import type { BookingField, BookingFormValues, BookingInput } from '../models/types'

export type BookingErrors = Partial<Record<BookingField, string>>

export interface BookingValidationResult {
  data: BookingInput | null
  errors: BookingErrors
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const QUANTITY_PATTERN = /^[1-5]$/

export function valuesFromFormData(formData: FormData): BookingFormValues {
  return {
    itemId: stringValue(formData.get('itemId')),
    name: stringValue(formData.get('name')),
    email: stringValue(formData.get('email')),
    quantity: stringValue(formData.get('quantity')),
    comment: stringValue(formData.get('comment')),
  }
}

export function validateBooking(values: BookingFormValues): BookingValidationResult {
  const errors: BookingErrors = {}
  const itemId = values.itemId.trim()
  const name = values.name.trim()
  const email = values.email.trim()
  const quantity = values.quantity.trim()
  const comment = values.comment

  if (!itemId) {
    errors.itemId = 'Выберите предложение из каталога.'
  }

  if (name.length < 2 || name.length > 60) {
    errors.name = 'Имя должно содержать от 2 до 60 символов.'
  }

  if (!email) {
    errors.email = 'Укажите электронную почту.'
  } else if (email.length > 120 || !EMAIL_PATTERN.test(email)) {
    errors.email = 'Введите почту в формате name@example.ru, не более 120 символов.'
  }

  if (!quantity) {
    errors.quantity = 'Укажите количество мест.'
  } else if (!QUANTITY_PATTERN.test(quantity)) {
    errors.quantity = 'Количество должно быть целым числом от 1 до 5.'
  }

  if (comment.length > 200) {
    errors.comment = 'Комментарий должен содержать не более 200 символов.'
  }

  if (Object.keys(errors).length > 0) {
    return { data: null, errors }
  }

  return {
    data: {
      itemId,
      name,
      email,
      quantity: Number(quantity),
      comment,
    },
    errors,
  }
}

function stringValue(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value : ''
}

import assert from 'node:assert/strict'

const baseUrl = process.env.API_URL ?? 'http://127.0.0.1:3001'

async function request(path, { method = 'GET', body, contentType } = {}) {
  const headers = {}
  let payload

  if (body !== undefined) {
    payload = typeof body === 'string' ? body : JSON.stringify(body)
    headers['Content-Type'] = contentType ?? 'application/json'
  }

  const response = await fetch(`${baseUrl}${path}`, { method, headers, body: payload })
  const text = await response.text()
  let data = null

  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }

  return { status: response.status, data, headers: response.headers }
}

function booking(itemId, quantity, name = 'Проверка') {
  return {
    itemId,
    name,
    email: 'check@example.com',
    quantity,
    comment: '<b>пример</b>',
  }
}

function expectStatus(result, status, code) {
  assert.equal(result.status, status, JSON.stringify(result.data))
  if (code) assert.equal(result.data?.error?.code, code)
}

console.log('S01: исходный каталог')
const initialItems = await request('/api/items')
expectStatus(initialItems, 200)
assert.equal(initialItems.data.length, 12)
assert.deepEqual(new Set(initialItems.data.map((item) => item.category)).size, 3)
assert.equal(initialItems.data.find((item) => item.id === 'item-a')?.capacity, 5)
assert.equal(initialItems.data.find((item) => item.id === 'item-a')?.remaining, 5)
assert.equal(initialItems.data.find((item) => item.id === 'item-b')?.capacity, 8)
assert.equal(initialItems.data.find((item) => item.id === 'item-b')?.remaining, 8)
expectStatus(await request('/api/bookings'), 200)

console.log('S06: последовательность лимита')
const a1 = await request('/api/bookings', { method: 'POST', body: booking('item-a', 4) })
expectStatus(a1, 201)
const a2 = await request('/api/bookings', { method: 'POST', body: booking('item-a', 1) })
expectStatus(a2, 201)
expectStatus(
  await request('/api/bookings', { method: 'POST', body: booking('item-a', 1) }),
  409,
  'CAPACITY_EXCEEDED',
)
const b1 = await request('/api/bookings', { method: 'POST', body: booking('item-b', 3) })
expectStatus(b1, 201)
expectStatus(
  await request(`/api/bookings/${a1.data.id}`, {
    method: 'PATCH',
    body: { status: 'cancelled' },
  }),
  200,
)
expectStatus(
  await request(`/api/bookings/${a1.data.id}`, {
    method: 'PATCH',
    body: { status: 'cancelled' },
  }),
  200,
)
const a3 = await request('/api/bookings', { method: 'POST', body: booking('item-a', 2) })
expectStatus(a3, 201)

const finalItems = await request('/api/items')
assert.equal(finalItems.data.find((item) => item.id === 'item-a')?.remaining, 2)
assert.equal(finalItems.data.find((item) => item.id === 'item-b')?.remaining, 5)
const finalBookings = await request('/api/bookings')
assert.equal(finalBookings.data.length, 4)
assert.equal(finalBookings.data.filter((item) => item.status === 'active').length, 3)
assert.equal(finalBookings.data.filter((item) => item.status === 'cancelled').length, 1)
assert.equal(finalBookings.data[0].id, a3.data.id)

console.log('S10: ошибки контракта')
const invalidRequests = [
  ['quantity is a string', booking('item-b', '2'), 400, 'VALIDATION_ERROR'],
  ['quantity is zero', booking('item-b', 0), 400, 'VALIDATION_ERROR'],
  ['quantity is fractional', booking('item-b', 2.5), 400, 'VALIDATION_ERROR'],
  ['quantity is too large', booking('item-b', 6), 400, 'VALIDATION_ERROR'],
  ['unknown item', booking('missing', 1), 404, 'NOT_FOUND'],
  ['blank name', { ...booking('item-b', 1), name: '   ' }, 400, 'VALIDATION_ERROR'],
  ['invalid email', { ...booking('item-b', 1), email: 'not-an-email' }, 400, 'VALIDATION_ERROR'],
  ['unknown field', { ...booking('item-b', 1), status: 'active' }, 400, 'VALIDATION_ERROR'],
]

for (const [label, body, status, code] of invalidRequests) {
  expectStatus(await request('/api/bookings', { method: 'POST', body }), status, code)
  console.log(`  ${label}: ${status} ${code}`)
}

expectStatus(
  await request('/api/bookings', {
    method: 'POST',
    body: '{"itemId":',
    contentType: 'application/json',
  }),
  400,
  'INVALID_JSON',
)
expectStatus(
  await request('/api/bookings', {
    method: 'POST',
    body: JSON.stringify(booking('item-b', 1)),
    contentType: 'text/plain',
  }),
  415,
  'UNSUPPORTED_MEDIA_TYPE',
)
expectStatus(await request('/api/items', { method: 'POST', body: {} }), 405, 'METHOD_NOT_ALLOWED')
expectStatus(await request('/api/unknown'), 404, 'NOT_FOUND')
expectStatus(
  await request(`/api/bookings/${a2.data.id}`, { method: 'PATCH', body: { status: 'active' } }),
  400,
  'VALIDATION_ERROR',
)
assert.equal((await request('/api/bookings')).data.length, 4)

console.log('Готово: S01, S06 и S10 пройдены. Заявки:', {
  a1: a1.data.id,
  a2: a2.data.id,
  b1: b1.data.id,
  a3: a3.data.id,
})

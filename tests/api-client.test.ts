import { afterEach, describe, expect, it, vi } from 'vitest'
import { getBookings, getItems } from '../src/api/client'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('API client transport boundary', () => {
  it('parses a successful response after runtime validation', async () => {
    const item = {
      id: 'item-a',
      title: 'Стол у окна',
      category: 'desks',
      description: 'Светлое рабочее место для проверки ответа API.',
      feature: 'Окно',
      capacity: 5,
      remaining: 5,
    }
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify([item]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(getItems()).resolves.toEqual([item])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not turn an HTTP error into a successful result', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { code: 'STORAGE_ERROR', message: 'Ошибка' } }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    )

    await expect(getBookings()).rejects.toMatchObject({
      kind: 'http',
      status: 500,
      code: 'STORAGE_ERROR',
    })
  })

  it('distinguishes a rejected transport and a malformed successful response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')))
    await expect(getBookings()).rejects.toMatchObject({ kind: 'network' })

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 200 })))
    await expect(getBookings()).rejects.toMatchObject({ kind: 'malformed' })
  })
})

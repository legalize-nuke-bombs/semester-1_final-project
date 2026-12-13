import { randomUUID } from 'node:crypto'
import { open, mkdir, readFile, rename, unlink } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { calculateRemaining } from '../src/domain/availability.ts'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export const seedFile = join(projectRoot, 'data', 'seed.json')
export const dataFile = process.env.DATA_FILE
  ? resolve(process.env.DATA_FILE)
  : join(projectRoot, '.runtime', 'data.json')

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isItem(value) {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.title === 'string' &&
    value.title.trim().length >= 3 &&
    value.title.trim().length <= 80 &&
    ['desks', 'rooms', 'booths'].includes(value.category) &&
    typeof value.description === 'string' &&
    value.description.length >= 40 &&
    value.description.length <= 400 &&
    typeof value.feature === 'string' &&
    value.feature.length >= 1 &&
    value.feature.length <= 80 &&
    Number.isInteger(value.capacity) &&
    value.capacity >= 3 &&
    value.capacity <= 20
  )
}

function isBooking(value) {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.itemId === 'string' &&
    typeof value.name === 'string' &&
    value.name.trim().length >= 2 &&
    value.name.trim().length <= 60 &&
    typeof value.email === 'string' &&
    value.email.length <= 120 &&
    Number.isInteger(value.quantity) &&
    value.quantity >= 1 &&
    value.quantity <= 5 &&
    typeof value.comment === 'string' &&
    value.comment.length <= 200 &&
    (value.status === 'active' || value.status === 'cancelled') &&
    typeof value.createdAt === 'string' &&
    !Number.isNaN(Date.parse(value.createdAt))
  )
}

function isState(value) {
  if (!isRecord(value) || !Array.isArray(value.items) || !Array.isArray(value.bookings)) {
    return false
  }

  if (!value.items.every(isItem) || !value.bookings.every(isBooking)) return false

  const itemIds = new Set(value.items.map((item) => item.id))
  const bookingIds = new Set(value.bookings.map((booking) => booking.id))
  if (itemIds.size !== value.items.length || bookingIds.size !== value.bookings.length) return false

  return (
    value.bookings.every((booking) => itemIds.has(booking.itemId)) &&
    value.items.every((item) => calculateRemaining(item, value.bookings) >= 0)
  )
}

async function readState(filePath) {
  const source = await readFile(filePath, 'utf8')
  const state = JSON.parse(source)

  if (!isState(state)) {
    throw new Error('The data file does not contain a valid state object')
  }

  return state
}

export async function writeStateAtomically(filePath, state) {
  const directory = dirname(filePath)
  const temporaryFile = join(directory, `.${basename(filePath)}.${process.pid}.${randomUUID()}.tmp`)
  let handle

  await mkdir(directory, { recursive: true })

  try {
    handle = await open(temporaryFile, 'wx')
    await handle.writeFile(`${JSON.stringify(state, null, 2)}\n`, 'utf8')
    await handle.sync()
    await handle.close()
    handle = undefined
    await rename(temporaryFile, filePath)
  } catch (error) {
    if (handle) {
      await handle.close().catch(() => {})
    }
    await unlink(temporaryFile).catch(() => {})
    throw error
  }
}

export async function resetFromSeed() {
  const state = await readState(seedFile)
  await writeStateAtomically(dataFile, state)
}

function publicBooking(booking) {
  return {
    id: booking.id,
    itemId: booking.itemId,
    name: booking.name,
    email: booking.email,
    quantity: booking.quantity,
    comment: booking.comment,
    status: booking.status,
    createdAt: booking.createdAt,
  }
}

export class DataStore {
  constructor(filePath = dataFile) {
    this.filePath = filePath
    this.state = undefined
    this.initializationError = undefined
    this.queue = Promise.resolve()
    this.ready = this.initialize().catch((error) => {
      this.initializationError = error
      console.error(`STORAGE_ERROR: could not load ${filePath}: ${error.message}`)
    })
  }

  async initialize() {
    let state

    try {
      state = await readState(this.filePath)
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error
      }

      state = await readState(seedFile)
      await writeStateAtomically(this.filePath, state)
    }

    this.state = state
  }

  assertReady() {
    if (this.initializationError) {
      throw this.initializationError
    }
  }

  remainingFor(item) {
    return calculateRemaining(item, this.state.bookings)
  }

  withRemaining(item) {
    return { ...item, remaining: this.remainingFor(item) }
  }

  async listItems() {
    await this.ready
    this.assertReady()
    return this.state.items.map((item) => this.withRemaining(item))
  }

  async getItem(id) {
    await this.ready
    this.assertReady()
    const item = this.state.items.find((candidate) => candidate.id === id)
    return item ? this.withRemaining(item) : undefined
  }

  async listBookings() {
    await this.ready
    this.assertReady()
    return this.state.bookings.map(publicBooking)
  }

  mutate(operation) {
    const result = this.queue.then(async () => {
      await this.ready
      this.assertReady()
      return operation()
    })

    this.queue = result.catch(() => {})
    return result
  }

  async createBooking(details) {
    return this.mutate(async () => {
      const item = this.state.items.find((candidate) => candidate.id === details.itemId)

      if (!item) {
        return { kind: 'not-found' }
      }

      if (details.quantity > this.remainingFor(item)) {
        return { kind: 'capacity-exceeded' }
      }

      const booking = {
        id: randomUUID(),
        ...details,
        status: 'active',
        createdAt: new Date().toISOString(),
      }
      const nextState = {
        ...this.state,
        bookings: [booking, ...this.state.bookings],
      }

      await writeStateAtomically(this.filePath, nextState)
      this.state = nextState
      return { kind: 'created', booking: publicBooking(booking) }
    })
  }

  async cancelBooking(id) {
    return this.mutate(async () => {
      const index = this.state.bookings.findIndex((booking) => booking.id === id)

      if (index === -1) {
        return { kind: 'not-found' }
      }

      const booking = this.state.bookings[index]

      if (booking.status === 'cancelled') {
        return { kind: 'cancelled', booking: publicBooking(booking) }
      }

      const cancelledBooking = { ...booking, status: 'cancelled' }
      const bookings = [...this.state.bookings]
      bookings[index] = cancelledBooking
      const nextState = { ...this.state, bookings }

      await writeStateAtomically(this.filePath, nextState)
      this.state = nextState
      return { kind: 'cancelled', booking: publicBooking(cancelledBooking) }
    })
  }
}

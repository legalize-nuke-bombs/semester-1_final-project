import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { dirname, extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DataStore } from './storage.mjs'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const distDirectory = resolve(projectRoot, 'dist')
const store = new DataStore()
const maximumBodySize = 64 * 1024

const mimeTypes = new Map([
  ['.avif', 'image/avif'],
  ['.css', 'text/css; charset=utf-8'],
  ['.gif', 'image/gif'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/x-icon'],
  ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.otf', 'font/otf'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml; charset=utf-8'],
  ['.ttf', 'font/ttf'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.wasm', 'application/wasm'],
  ['.webp', 'image/webp'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
])

class HttpError extends Error {
  constructor(status, code, message, headers = {}) {
    super(message)
    this.status = status
    this.code = code
    this.headers = headers
  }
}

function sendJson(response, status, body, headers = {}) {
  if (response.writableEnded || response.destroyed) {
    return
  }

  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    ...headers,
  })
  response.end(payload)
}

function sendError(response, error) {
  const status = error instanceof HttpError ? error.status : 500
  const code = error instanceof HttpError ? error.code : 'STORAGE_ERROR'
  const message = error instanceof HttpError ? error.message : 'Storage error'
  const headers = error instanceof HttpError ? error.headers : {}

  if (!(error instanceof HttpError)) {
    console.error(`STORAGE_ERROR: ${error.message}`)
  }

  sendJson(response, status, { error: { code, message } }, headers)
}

function methodNotAllowed(allow) {
  return new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed', { Allow: allow })
}

function requireJsonContentType(request) {
  const contentType = request.headers['content-type']
  const mediaType = typeof contentType === 'string' ? contentType.split(';', 1)[0].trim() : ''

  if (mediaType.toLowerCase() !== 'application/json') {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json')
  }
}

async function readBody(request) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = []
    let size = 0
    let tooLarge = false

    request.on('data', (chunk) => {
      size += chunk.length

      if (size > maximumBodySize) {
        tooLarge = true
        chunks.length = 0
      } else if (!tooLarge) {
        chunks.push(chunk)
      }
    })
    request.on('end', () => {
      if (tooLarge) {
        rejectBody(new HttpError(400, 'VALIDATION_ERROR', 'Request body is too large'))
        return
      }

      resolveBody(Buffer.concat(chunks).toString('utf8'))
    })
    request.on('aborted', () => {
      rejectBody(new HttpError(400, 'INVALID_JSON', 'Request body could not be read'))
    })
    request.on('error', () => {
      rejectBody(new HttpError(400, 'INVALID_JSON', 'Request body could not be read'))
    })
  })
}

async function readJson(request) {
  const source = await readBody(request)

  try {
    return JSON.parse(source)
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must contain valid JSON')
  }
}

function requireObject(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object')
  }
}

function rejectUnknownFields(body, allowedFields) {
  const unknownField = Object.keys(body).find((field) => !allowedFields.includes(field))

  if (unknownField) {
    throw new HttpError(400, 'VALIDATION_ERROR', `Unknown field: ${unknownField}`)
  }
}

function validateNewBooking(body) {
  requireObject(body)
  const requiredFields = ['itemId', 'name', 'email', 'quantity']
  const allowedFields = [...requiredFields, 'comment']
  rejectUnknownFields(body, allowedFields)

  for (const field of requiredFields) {
    if (!Object.hasOwn(body, field)) {
      throw new HttpError(400, 'VALIDATION_ERROR', `Missing field: ${field}`)
    }
  }

  if (typeof body.itemId !== 'string' || body.itemId.trim().length === 0) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'itemId must be a non-empty string')
  }

  const name = typeof body.name === 'string' ? body.name.trim() : ''

  if (name.length < 2 || name.length > 60) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'name must contain 2 to 60 trimmed characters')
  }

  const email = typeof body.email === 'string' ? body.email.trim() : ''
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

  if (email.length === 0 || email.length > 120 || !emailPattern.test(email)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'email must be a valid email address')
  }

  if (!Number.isInteger(body.quantity) || body.quantity < 1 || body.quantity > 3) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'quantity must be an integer from 1 to 3')
  }

  if (
    Object.hasOwn(body, 'comment') &&
    (typeof body.comment !== 'string' || body.comment.length > 200)
  ) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      'comment must be a string of at most 200 characters',
    )
  }

  return {
    itemId: body.itemId,
    name,
    email,
    quantity: body.quantity,
    comment: body.comment ?? '',
  }
}

function validateCancellation(body) {
  requireObject(body)
  rejectUnknownFields(body, ['status'])

  if (!Object.hasOwn(body, 'status') || body.status !== 'cancelled') {
    throw new HttpError(400, 'VALIDATION_ERROR', 'status must be cancelled')
  }
}

function decodeRouteId(value) {
  try {
    return decodeURIComponent(value)
  } catch {
    throw new HttpError(404, 'NOT_FOUND', 'Route not found')
  }
}

async function handleApi(request, response, pathname) {
  const method = request.method ?? 'GET'

  if (pathname === '/api/items') {
    if (method !== 'GET') {
      throw methodNotAllowed('GET')
    }

    sendJson(response, 200, await store.listItems())
    return
  }

  const itemMatch = /^\/api\/items\/([^/]+)$/.exec(pathname)

  if (itemMatch) {
    if (method !== 'GET') {
      throw methodNotAllowed('GET')
    }

    const item = await store.getItem(decodeRouteId(itemMatch[1]))

    if (!item) {
      throw new HttpError(404, 'NOT_FOUND', 'Item not found')
    }

    sendJson(response, 200, item)
    return
  }

  if (pathname === '/api/bookings') {
    if (method === 'GET') {
      sendJson(response, 200, await store.listBookings())
      return
    }

    if (method !== 'POST') {
      throw methodNotAllowed('GET, POST')
    }

    requireJsonContentType(request)
    const details = validateNewBooking(await readJson(request))
    const result = await store.createBooking(details)

    if (result.kind === 'not-found') {
      throw new HttpError(404, 'NOT_FOUND', 'Item not found')
    }

    if (result.kind === 'capacity-exceeded') {
      throw new HttpError(409, 'CAPACITY_EXCEEDED', 'Not enough remaining capacity')
    }

    sendJson(response, 201, result.booking)
    return
  }

  const bookingMatch = /^\/api\/bookings\/([^/]+)$/.exec(pathname)

  if (bookingMatch) {
    if (method !== 'PATCH') {
      throw methodNotAllowed('PATCH')
    }

    requireJsonContentType(request)
    validateCancellation(await readJson(request))
    const result = await store.cancelBooking(decodeRouteId(bookingMatch[1]))

    if (result.kind === 'not-found') {
      throw new HttpError(404, 'NOT_FOUND', 'Booking not found')
    }

    sendJson(response, 200, result.booking)
    return
  }

  throw new HttpError(404, 'NOT_FOUND', 'Route not found')
}

function isInsideDist(filePath) {
  return filePath === distDirectory || filePath.startsWith(`${distDirectory}${sep}`)
}

async function readStaticFile(candidate) {
  try {
    const details = await stat(candidate)
    const filePath = details.isDirectory() ? resolve(candidate, 'index.html') : candidate

    if (!isInsideDist(filePath)) {
      return undefined
    }

    return { filePath, content: await readFile(filePath) }
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'EISDIR') {
      return undefined
    }

    throw error
  }
}

async function serveStatic(request, response, pathname) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    throw methodNotAllowed('GET, HEAD')
  }

  let decodedPath

  try {
    decodedPath = decodeURIComponent(pathname)
  } catch {
    throw new HttpError(404, 'NOT_FOUND', 'File not found')
  }

  if (decodedPath.includes('\0')) {
    throw new HttpError(404, 'NOT_FOUND', 'File not found')
  }

  const relativePath = decodedPath.replace(/^[/\\]+/, '')
  const candidate = resolve(distDirectory, relativePath || 'index.html')

  if (!isInsideDist(candidate)) {
    throw new HttpError(404, 'NOT_FOUND', 'File not found')
  }

  let file = await readStaticFile(candidate)

  if (!file) {
    file = await readStaticFile(resolve(distDirectory, 'index.html'))
  }

  if (!file) {
    throw new HttpError(404, 'NOT_FOUND', 'File not found')
  }

  const contentType =
    mimeTypes.get(extname(file.filePath).toLowerCase()) ?? 'application/octet-stream'
  response.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': file.content.length,
  })
  response.end(request.method === 'HEAD' ? undefined : file.content)
}

async function handleRequest(request, response) {
  let pathname

  try {
    pathname = new URL(request.url ?? '/', 'http://localhost').pathname
  } catch {
    throw new HttpError(404, 'NOT_FOUND', 'Route not found')
  }

  if (pathname === '/api' || pathname.startsWith('/api/')) {
    await handleApi(request, response, pathname)
    return
  }

  if (process.env.SERVE_STATIC === 'false') {
    throw new HttpError(404, 'NOT_FOUND', 'Route not found')
  }

  await serveStatic(request, response, pathname)
}

const server = createServer((request, response) => {
  handleRequest(request, response).catch((error) => sendError(response, error))
})

const host = process.env.HOST || '127.0.0.1'
const port = process.env.PORT === undefined ? 3001 : Number(process.env.PORT)

if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('PORT must be an integer from 0 to 65535')
  process.exitCode = 1
} else {
  server.on('error', (error) => {
    console.error(`Server error: ${error.message}`)
    process.exitCode = 1
  })
  server.listen(port, host, () => {
    console.log(`Server listening on http://${host}:${port}`)
  })
}

function shutdown() {
  server.close(() => {
    process.exitCode = 0
  })
}

process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)

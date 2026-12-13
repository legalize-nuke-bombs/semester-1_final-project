import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const temporaryRoot = await mkdtemp(join(projectRoot, '.runtime', 'storage-check-'))
const children = new Set()

async function startServer(port, dataFile) {
  const child = spawn(process.execPath, [join(projectRoot, 'server', 'index.mjs')], {
    cwd: projectRoot,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      DATA_FILE: dataFile,
      SERVE_STATIC: 'false',
    },
    stdio: 'pipe',
  })
  children.add(child)
  return child
}

async function stopServer(child) {
  if (child.exitCode !== null || child.signalCode !== null) return
  child.kill()
  await once(child, 'exit')
  children.delete(child)
}

async function waitForResponse(port, expectedStatus) {
  let lastError

  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/items`)
      if (response.status === expectedStatus) return response
    } catch (error) {
      lastError = error
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 100))
  }

  throw lastError ?? new Error(`Server on ${port} did not return ${expectedStatus}`)
}

try {
  const dataFile = join(temporaryRoot, 'data.json')
  const backupFile = join(temporaryRoot, 'backup.json')
  await copyFile(join(projectRoot, 'data', 'seed.json'), dataFile)
  const writeFailureServer = await startServer(3012, dataFile)
  await waitForResponse(3012, 200)

  await rename(dataFile, backupFile)
  await mkdir(dataFile)
  const failedWrite = await fetch('http://127.0.0.1:3012/api/bookings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      itemId: 'item-a',
      name: 'Проверка записи',
      email: 'storage@example.com',
      quantity: 1,
    }),
  })
  assert.equal(failedWrite.status, 500)
  assert.equal((await failedWrite.json()).error.code, 'STORAGE_ERROR')

  const bookings = await (await fetch('http://127.0.0.1:3012/api/bookings')).json()
  const items = await (await fetch('http://127.0.0.1:3012/api/items')).json()
  assert.equal(bookings.length, 0)
  assert.equal(items.find((item) => item.id === 'item-a').remaining, 5)
  assert.equal(JSON.parse(await readFile(backupFile, 'utf8')).bookings.length, 0)
  await stopServer(writeFailureServer)
  console.log('Отказ записи: 500 STORAGE_ERROR, ложной заявки нет, исходный файл сохранён')

  const corruptFile = join(temporaryRoot, 'corrupt.json')
  await writeFile(corruptFile, '{broken', 'utf8')
  const corruptServer = await startServer(3013, corruptFile)
  const corruptResponse = await waitForResponse(3013, 500)
  assert.equal((await corruptResponse.json()).error.code, 'STORAGE_ERROR')
  assert.equal(await readFile(corruptFile, 'utf8'), '{broken')
  await stopServer(corruptServer)
  console.log('Повреждённый файл: 500 STORAGE_ERROR, содержимое не заменено seed')

  const schemaFile = join(temporaryRoot, 'schema.json')
  const invalidState = JSON.parse(await readFile(join(projectRoot, 'data', 'seed.json'), 'utf8'))
  invalidState.bookings.push({
    id: 'invalid-booking',
    itemId: 'item-a',
    name: 'Проверка',
    email: 'schema@example.com',
    quantity: '2',
    comment: '',
    status: 'active',
    createdAt: '2026-12-13T12:00:00.000Z',
  })
  const schemaSource = JSON.stringify(invalidState)
  await writeFile(schemaFile, schemaSource, 'utf8')
  const schemaServer = await startServer(3014, schemaFile)
  const schemaResponse = await waitForResponse(3014, 500)
  assert.equal((await schemaResponse.json()).error.code, 'STORAGE_ERROR')
  assert.equal(await readFile(schemaFile, 'utf8'), schemaSource)
  await stopServer(schemaServer)
  console.log('Неверная структура данных: 500 STORAGE_ERROR, файл сохранён')
  console.log('S12 пройден на временной копии данных')
} finally {
  for (const child of children) {
    await stopServer(child)
  }
  await rm(temporaryRoot, { recursive: true, force: true })
}

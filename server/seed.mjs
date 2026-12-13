import { dataFile, resetFromSeed } from './storage.mjs'

try {
  await resetFromSeed()
  console.log(`Runtime data reset from seed: ${dataFile}`)
} catch (error) {
  console.error(`STORAGE_ERROR: could not reset runtime data: ${error.message}`)
  process.exitCode = 1
}

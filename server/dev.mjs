import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const serverDirectory = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(serverDirectory, '..')
let shuttingDown = false

function launch(args, env = process.env) {
  return spawn(process.execPath, args, {
    cwd: projectRoot,
    env,
    stdio: 'inherit',
  })
}

const backend = launch([join(serverDirectory, 'index.mjs')], {
  ...process.env,
  HOST: '127.0.0.1',
  PORT: '3001',
  SERVE_STATIC: 'false',
})
const frontend = launch([
  join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js'),
  '--host',
  '127.0.0.1',
])
const children = [backend, frontend]

function stop(exitCode = 0) {
  if (shuttingDown) {
    return
  }

  shuttingDown = true
  process.exitCode = exitCode

  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill()
    }
  }
}

for (const child of children) {
  child.on('error', (error) => {
    console.error(`Could not start development process: ${error.message}`)
    stop(1)
  })
  child.on('exit', (code) => {
    if (!shuttingDown) {
      stop(code ?? 1)
    }
  })
}

process.once('SIGINT', () => stop())
process.once('SIGTERM', () => stop())

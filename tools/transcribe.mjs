import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { open } from 'node:fs/promises'
import { request } from 'node:http'
import { isAbsolute } from 'node:path'

const limit = 16 * 1024 * 1024

async function readClip(path) {
  const file = await open(path, 'r')
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size < 44 || stat.size > limit) throw Error()
    const data = Buffer.alloc(stat.size)
    const { bytesRead } = await file.read(data)
    if (bytesRead !== data.length || data.toString('latin1', 0, 4) !== 'RIFF' ||
        data.toString('latin1', 8, 12) !== 'WAVE' || data.readUInt32LE(4) !== data.length - 8) throw Error()
    return data
  } finally {
    await file.close()
  }
}

async function send(port, token, clip, signal) {
  const req = request({
    host: '127.0.0.1', port, path: '/v1/transcribe', method: 'POST', agent: false, signal,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'audio/wav', 'Content-Length': clip.length },
  })
  const response = once(req, 'response')
  req.end(clip)
  const [res] = await response
  try {
    const size = Number(res.headers['content-length'])
    if (res.statusCode !== 200 || res.headers['content-type'] !== 'application/json' ||
        !Number.isInteger(size) || size < 1 || size > 65536) throw Error()
    const parts = []
    for await (const chunk of res) parts.push(chunk)
    const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts)))
    if (body.schema_version !== 1 || typeof body.text !== 'string' ||
        /[\x00-\x08\x0b-\x1f\x7f-\x9f]/u.test(body.text) || body.text.includes(token)) throw Error()
    return body.text
  } finally {
    res.destroy()
  }
}

async function run([path, command, ...args]) {
  if (!path || !command || !isAbsolute(command)) throw Error()
  const clip = await readClip(path)
  const token = randomBytes(32).toString('hex')
  const env = {}
  for (const key of ['PATH', 'SystemRoot', 'HOME', 'USERPROFILE', 'TEMP', 'TMP', 'LOCALAPPDATA', 'APPDATA']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  const child = spawn(command, args, { env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
  const controller = new AbortController()
  const stop = () => {
    controller.abort()
    child.stdout.destroy()
    child.kill('SIGKILL')
  }
  const timer = setTimeout(stop, 180000)
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  child.stdin.on('error', stop)
  child.once('exit', () => controller.abort())
  try {
    await once(child, 'spawn')
    child.stdin.write(token + '\n')
    let line = ''
    for await (const chunk of child.stdout.iterator({ destroyOnReturn: false })) {
      line += chunk.toString('utf8')
      if (line.length > 128) throw Error()
      if (line.includes('\n')) break
    }
    if (!line.endsWith('\n')) throw Error()
    const { port } = JSON.parse(line)
    if (!Number.isInteger(port) || port < 1024 || port > 65535 || controller.signal.aborted) throw Error()
    return await send(port, token, clip, controller.signal)
  } finally {
    clearTimeout(timer)
    child.stdin.end()
    child.stdout.destroy()
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const force = setTimeout(stop, 2000)
      await once(child, 'exit')
      clearTimeout(force)
    }
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
  }
}

try {
  process.stdout.write(await run(process.argv.slice(2)) + '\n')
} catch {
  console.error('Transcription failed. Check WAV and local service. Usage: node tools/transcribe.mjs clip.wav ABSOLUTE_EXECUTABLE [args...]')
  process.exitCode = 1
}

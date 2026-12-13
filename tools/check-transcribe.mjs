import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const fake = `
  const http = require('node:http')
  if (process.env.TEST_PRIVATE) process.exit(1)
  process.stdin.once('data', data => {
    const token = data.toString().trim()
    const server = http.createServer(async (req, res) => {
      const chunks = []
      for await (const part of req) chunks.push(part)
      if (req.headers.authorization !== 'Bearer ' + token || token.length !== 64 ||
          req.url !== '/v1/transcribe' || req.method !== 'POST' ||
          req.headers['content-type'] !== 'audio/wav' || Buffer.concat(chunks).length !== 46) process.exit(1)
      const body = JSON.stringify({schema_version: 1, text: process.argv[1] === 'bad' ? 42 : 'Edit me'})
      res.writeHead(200, {'Content-Type':'application/json', 'Content-Length':body.length})
      res.end(body)
    })
    server.listen(0, '127.0.0.1', () => console.log(JSON.stringify({port:server.address().port})))
    process.stdin.on('end', () => server.close())
  })
`

test('fake local process receives the WAV and only validated text reaches stdout', t => {
  const dir = mkdtempSync(join(tmpdir(), 'clip-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'sample.wav')
  writeFileSync(path, Buffer.from('524946462600000057415645666d74201000000001000100803e0000007d00000200100064617461020000000000', 'hex'))
  function call(code, mode) {
    return spawnSync(process.execPath, ['tools/transcribe.mjs', path, process.execPath, '-e', code, mode],
      { encoding: 'utf8', timeout: 6000, env: { ...process.env, TEST_PRIVATE: 'hidden', INBOX_SWEEP_FAKE: '1' } })
  }
  const result = call(fake, 'ok')
  assert.equal(result.status, 0)
  assert.equal(result.stdout, 'Edit me\n')
  assert.equal(result.stderr, '')
  for (const code of [fake, 'console.log("private")', 'console.log(JSON.stringify({port:80}))']) {
    const failed = call(code, 'bad')
    assert.equal(failed.status, 1)
    assert.equal(failed.stdout, '')
    assert.doesNotMatch(failed.stderr, /private/)
  }
  writeFileSync(path, 'invalid')
  assert.equal(call(fake, 'ok').status, 1)
})

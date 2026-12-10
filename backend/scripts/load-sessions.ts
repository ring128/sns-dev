import { readFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'

async function cookieInput(index: number, signal: AbortSignal) {
  if (!process.stdin.isTTY)
    throw new Error('LOAD_COOKIES_FILE is required for non-interactive execution')
  const output = new Writable({
    write(_chunk, _encoding, done) {
      done()
    },
  })
  const input = createInterface({ input: process.stdin, output, terminal: true })
  process.stdout.write('Account ' + (index + 1) + ' Cookie (hidden): ')
  try {
    return await new Promise<string>((resolve, reject) => {
      input.once('SIGINT', () => reject(new Error('Cookie input cancelled')))
      input.question('', { signal }).then(resolve, reject)
    })
  } finally {
    input.close()
    output.end()
    process.stdout.write('\n')
  }
}

export async function readLoadCookies(signal: AbortSignal, minimum = 2) {
  const count = Number(process.env.LOAD_ACCOUNTS ?? 10)
  if (!Number.isInteger(count) || count < minimum || count > 100)
    throw new Error('LOAD_ACCOUNTS must be ' + minimum + '..100')
  const values: unknown = process.env.LOAD_COOKIES_FILE
    ? JSON.parse(await readFile(process.env.LOAD_COOKIES_FILE, 'utf8'))
    : await (async () => {
        const cookies: string[] = []
        for (let i = 0; i < count; i++) cookies.push(await cookieInput(i, signal))
        return cookies
      })()
  if (!Array.isArray(values) || values.length < minimum)
    throw new Error('Not enough account sessions')
  return values.map((value: unknown) => {
    if (typeof value !== 'string') throw new Error('Cookie entries must be strings')
    const cookie = value.trim().replace(/^cookie:\s*/i, '')
    if (!cookie || /[^\x20-\x7e]/.test(cookie)) throw new Error('Invalid cookie characters')
    return cookie
  })
}

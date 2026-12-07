import { randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'

const endpoint = new URL(process.env.SPAM_URL || 'http://localhost:5173/api/topics')
let cookie = process.env.SPAM_COOKIE?.trim()
const count = Number(process.env.SPAM_COUNT ?? 100)
const concurrency = Number(process.env.SPAM_CONCURRENCY ?? 10)
const timeoutMs = Number(process.env.SPAM_TIMEOUT_MS ?? 10000)
const text = process.env.SPAM_TEXT || '負荷テスト'
const isOpinion = /^\/api\/topics\/\d+\/opinions$/.test(endpoint.pathname)
if (
  !['http:', 'https:'].includes(endpoint.protocol) ||
  !(endpoint.pathname === '/api/topics' || isOpinion)
) {
  throw new Error('SPAM_URL must end in /api/topics or /api/topics/<id>/opinions')
}
for (const [name, value] of Object.entries({
  SPAM_COUNT: count,
  SPAM_CONCURRENCY: concurrency,
  SPAM_TIMEOUT_MS: timeoutMs,
})) {
  if (!Number.isSafeInteger(value) || value < 1)
    throw new Error(name + ' must be a positive integer')
}
if (text.length > (isOpinion ? 1900 : 100)) throw new Error('SPAM_TEXT is too long')

if (!cookie && process.stdin.isTTY) {
  const hiddenOutput = new Writable({ write(_chunk, _encoding, done) { done() } })
  const input = createInterface({ input: process.stdin, output: hiddenOutput, terminal: true })
  const abort = new AbortController()
  const cancel = () => abort.abort()
  input.once('SIGINT', cancel)
  process.stdout.write('Cookieを貼り付けてEnter（入力は非表示）: ')
  try {
    cookie = (await input.question('', { signal: abort.signal })).trim()
  } finally {
    input.close()
    hiddenOutput.end()
    process.stdout.write('\n')
  }
}
if (!cookie) throw new Error('Cookieが空です。対話入力またはSPAM_COOKIEで指定してください')
cookie = cookie.replace(/^cookie:\s*/i, '')

const run = randomUUID().slice(0, 8)
const origin = process.env.SPAM_ORIGIN || endpoint.origin
const statuses: Record<string, number> = {}
const timings: number[] = []
const failures: Record<string, number> = {}
let next = 0
let stopping = false
process.on('SIGINT', () => {
  stopping = true
})

const started = performance.now()
console.log(
  JSON.stringify({ endpoint: endpoint.origin + endpoint.pathname, run, count, concurrency }),
)
await Promise.all(
  Array.from({ length: Math.min(count, concurrency) }, async () => {
    while (!stopping && next < count) {
      const index = next++
      const body = text + ' [' + run + ':' + index + ']'
      const start = performance.now()
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          redirect: 'error',
          headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: cookie },
          body: JSON.stringify(isOpinion ? { body } : { title: body, tags: ['負荷テスト'] }),
          signal: AbortSignal.timeout(timeoutMs),
        })
        // Read the response to include full response time and release the connection.
        await response.arrayBuffer()
        statuses[response.status] = (statuses[response.status] ?? 0) + 1
      } catch (error) {
        const name = error instanceof Error ? error.name : 'Error'
        failures[name] = (failures[name] ?? 0) + 1
      } finally {
        timings.push(performance.now() - start)
      }
    }
  }),
)
timings.sort((a, b) => a - b)
const elapsed = performance.now() - started
const percentile = (fraction: number) =>
  Number((timings[Math.ceil(timings.length * fraction) - 1] ?? 0).toFixed(1))
console.log(
  JSON.stringify(
    {
      run,
      sent: next,
      completed: timings.length,
      stopped: stopping,
      statuses,
      failures,
      elapsedMs: Number(elapsed.toFixed(1)),
      requestsPerSecond: Number(((timings.length * 1000) / elapsed).toFixed(1)),
      p50Ms: percentile(0.5),
      p95Ms: percentile(0.95),
    },
    null,
    2,
  ),
)
if (
  Object.keys(failures).length ||
  Object.keys(statuses).some((status) => Number(status) >= 400 && status !== '429')
) {
  process.exitCode = 1
}

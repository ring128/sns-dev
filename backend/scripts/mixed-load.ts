import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'

type Row = { id: number; [key: string]: any }
type Actor = { id: string; cookie: string }
type Sample = {
  count: number
  failed: number
  statuses: Record<string, number>
  ms: number[]
}
const integer = (name: string, fallback: number, max: number) => {
  const value = Number(process.env[name] ?? fallback)
  if (!Number.isInteger(value) || value < 1 || value > max)
    throw new Error(name + ' must be 1..' + max)
  return value
}
const base = new URL(process.env.LOAD_URL || 'http://localhost:5173')
if (
  !['http:', 'https:'].includes(base.protocol) ||
  base.username ||
  base.password ||
  base.pathname !== '/' ||
  base.search
) {
  throw new Error(
    'LOAD_URL must be an HTTP(S) origin without a path or credentials',
  )
}
const rate = integer('LOAD_RATE', 5, 100)
const stageSeconds = integer('LOAD_STAGE_SECONDS', 30, 3600)
const soakSeconds = integer('LOAD_SOAK_SECONDS', 600, 43200)
const spikeSeconds = integer('LOAD_SPIKE_SECONDS', 10, 300)
const smokeSeconds = integer('LOAD_SMOKE_SECONDS', 5, 60)
const concurrency = integer('LOAD_CONCURRENCY', 30, 200)
const timeout = integer('LOAD_TIMEOUT_MS', 10000, 120000)
const seedTopics = integer('LOAD_SEED_TOPICS', 25, 10000)
const seedOpinions = integer('LOAD_SEED_OPINIONS', 25, 10000)
const readP95 = integer('LOAD_READ_P95_MS', 500, 120000)
const writeP95 = integer('LOAD_WRITE_P95_MS', 1000, 120000)
const failureLimit = Number(process.env.LOAD_ERROR_RATE ?? 0.01)
if (!Number.isFinite(failureLimit) || failureLimit < 0 || failureLimit > 1)
  throw new Error('LOAD_ERROR_RATE must be 0..1')
const run = randomUUID().slice(0, 12)
const tag = 'load-' + run
const origin = process.env.LOAD_ORIGIN || base.origin
const controller = new AbortController()
let stopped = false
process.on('SIGINT', () => {
  stopped = true
  controller.abort()
})
const metrics = new Map<string, Sample>()
const issues: Record<string, number> = {}
const actors: Actor[] = []
const topics: Row[] = []
const createdOpinions: {
  id: number
  topicId: number
  authorId: string
  ownerId: string
}[] = []
const liked = new Set<string>()
const phaseResults: {
  name: string
  elapsedMs: number
  requests: number
  requestsPerSecond: number
  scheduled: number
  dropped: number
}[] = []
let phase = 'setup'
let scheduled = 0
let dropped = 0
let topicWrites = 0
let failedJourneys = 0
let serial = 0

function issue(message: string) {
  issues[message] = (issues[message] ?? 0) + 1
}
function check(condition: unknown, message: string) {
  if (!condition) {
    issue(message)
    throw new Error('check failed')
  }
}

async function request(
  name: string,
  path: string,
  actor?: Actor,
  method = 'GET',
  body?: unknown,
) {
  const key = phase + '/' + name
  const sample = metrics.get(key) ?? {
    count: 0,
    failed: 0,
    statuses: {},
    ms: [],
  }
  metrics.set(key, sample)
  const start = performance.now()
  let status = 'network-error'
  try {
    const response = await fetch(new URL(path, base), {
      method,
      redirect: 'error',
      signal: AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(timeout),
      ]),
      headers: {
        Origin: origin,
        ...(actor ? { Cookie: actor.cookie } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    status = String(response.status)
    const data = response.headers
      .get('content-type')
      ?.includes('application/json')
      ? await response.json()
      : await response.text()
    if (!response.ok) throw new Error('HTTP status')
    return { data, cursor: response.headers.get('x-next-cursor') }
  } catch {
    sample.failed++
    throw new Error(name + ' request failed')
  } finally {
    sample.count++
    sample.statuses[status] = (sample.statuses[status] ?? 0) + 1
    sample.ms.push(performance.now() - start)
  }
}

async function pages(name: string, path: string, actor?: Actor, maxPages = 2) {
  const rows: Row[] = []
  let cursor: string | null = null
  for (let i = 0; i < maxPages; i++) {
    const separator = path.includes('?') ? '&' : '?'
    const response = await request(
      name,
      path + (cursor ? separator + 'cursor=' + encodeURIComponent(cursor) : ''),
      actor,
    )
    const items = Array.isArray(response.data)
      ? response.data
      : response.data.opinions
    check(Array.isArray(items) && items.length <= 20, name + ': invalid page')
    const ids = new Set(rows.map((row) => row.id))
    check(
      items.every((row: Row) => !ids.has(row.id)),
      name + ': duplicate page items',
    )
    rows.push(...items)
    cursor = response.cursor
    if (!cursor) return rows
  }
  if (maxPages === 10000 && cursor)
    check(false, name + ': validation page limit exceeded')
  return rows
}

async function createTopic(actor: Actor) {
  const { data } = await request('topic-write', '/api/topics', actor, 'POST', {
    title: tag + ' topic ' + serial++,
    tags: [tag],
  })
  check(
    Number.isInteger(data.id) && data.authorId === actor.id,
    'topic author mismatch',
  )
  topics.push(data)
  topicWrites++
  return data as Row
}

async function createOpinion(actor: Actor, topic: Row) {
  const { data } = await request(
    'opinion-write',
    '/api/topics/' + topic.id + '/opinions',
    actor,
    'POST',
    { body: tag + ' opinion ' + serial++ },
  )
  check(
    Number.isInteger(data.id) &&
      data.authorId === actor.id &&
      data.topicId === topic.id,
    'opinion ownership mismatch',
  )
  createdOpinions.push({
    id: data.id,
    topicId: topic.id,
    authorId: actor.id,
    ownerId: topic.authorId,
  })
  return data as Row
}

async function cookieInput(index: number) {
  if (!process.stdin.isTTY)
    throw new Error(
      'LOAD_COOKIES_FILE is required for non-interactive execution',
    )
  const output = new Writable({
    write(_chunk, _encoding, done) {
      done()
    },
  })
  const input = createInterface({
    input: process.stdin,
    output,
    terminal: true,
  })
  input.once('SIGINT', () => {
    stopped = true
    controller.abort()
  })
  process.stdout.write('Account ' + (index + 1) + ' Cookie (hidden): ')
  try {
    return await input.question('', { signal: controller.signal })
  } finally {
    input.close()
    output.end()
    process.stdout.write('\n')
  }
}

const stages = [
  { name: 'smoke', seconds: smokeSeconds, rate },
  { name: 'normal', seconds: stageSeconds, rate },
  { name: 'stress', seconds: stageSeconds, rate: rate * 2 },
  { name: 'spike', seconds: spikeSeconds, rate: rate * 4 },
  { name: 'soak', seconds: soakSeconds, rate },
  { name: 'recovery', seconds: stageSeconds, rate },
]

async function journey(
  kind: number,
  actor: Actor,
  hot: Row,
  opinionId: number,
) {
  // Every phase runs the same mix; the arrival rate changes between phases.
  switch (kind) {
    case 0:
      await pages('home', '/api/topics', actor)
      await request(
        'views',
        '/api/topics/' + hot.id + '/views',
        actor,
        'POST',
        {},
      )
      break
    case 1:
      await pages('detail-hot', '/api/topics/' + hot.id + '/opinions', actor)
      break
    case 2:
      await pages('search', '/api/topics?q=' + tag + '&tag=' + tag, actor)
      await pages('tag-search', '/api/topics?tag=' + tag, actor)
      break
    case 3:
      await pages('trends', '/api/trends', actor)
      break
    case 4:
      await createOpinion(actor, hot)
      break
    case 5:
      for (let i = 0; i < 2; i++) {
        const { data } = await request(
          'empathy',
          '/api/opinions/' + opinionId + '/empathy',
          actor,
          'PUT',
          { active: true },
        )
        check(data.empathized === true, 'empathy not persisted')
        liked.add(actor.id)
      }
      break
    case 6: {
      const notices = await pages('notifications', '/api/notifications', actor)
      check(
        notices.every((row) => row.recipientId === actor.id),
        'notification isolation failed',
      )
      await request('unread', '/api/notifications/unread-count', actor)
      await request('mark-read', '/api/notifications/read', actor, 'POST', {})
      break
    }
    case 7: {
      const { data } = await request('profile', '/api/me', actor)
      check(data.id === actor.id, 'session isolation failed')
      await request('profile-write', '/api/me', actor, 'PATCH', {
        name: data.name,
        handle: data.handle,
        bio: data.bio,
        theme: data.theme,
        backgroundColor: data.backgroundColor,
        fontSizeLevel: data.fontSizeLevel,
      })
      await pages('own-topics', '/api/me/topics', actor)
      await pages('own-opinions', '/api/me/opinions', actor)
      break
    }
    case 8:
      await createTopic(actor)
      break
    case 9: {
      const document = await request('document', '/home')
      check(
        typeof document.data === 'string' && document.data.includes('<html'),
        'invalid document',
      )
      const assets = [
        ...document.data.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g),
      ] as RegExpMatchArray[]
      for (const asset of assets) await request('asset', asset[1]!)
      await pages('guest-home', '/api/topics')
      await pages(
        'detail-varied',
        '/api/topics/' + topics[serial++ % topics.length]!.id + '/opinions',
      )
      break
    }
  }
}

async function stage(
  config: (typeof stages)[number],
  hot: Row,
  opinionId: number,
) {
  phase = config.name
  console.log(
    JSON.stringify({
      phase,
      durationSeconds: config.seconds,
      journeysPerSecond: config.rate,
    }),
  )
  const pending = new Set<Promise<void>>()
  const start = performance.now()
  const beforeScheduled = scheduled
  const beforeDropped = dropped
  const covered = new Set<number>()
  const total = config.seconds * config.rate
  for (let i = 0; i < total && !stopped; i++) {
    const wait = start + (i * 1000) / config.rate - performance.now()
    if (wait > 0)
      await sleep(wait, undefined, { signal: controller.signal }).catch(
        () => {},
      )
    if (stopped) break
    scheduled++
    // Do not silently reduce the intended arrival rate when the server slows down.
    if (
      pending.size >= concurrency ||
      performance.now() > start + ((i + 1) * 1000) / config.rate
    ) {
      dropped++
      continue
    }
    const kind = i % 10
    covered.add(kind)
    const actor = actors[(Math.floor(i / 10) + kind) % actors.length]!
    const work = journey(kind, actor, hot, opinionId).catch(() => {
      if (!stopped) failedJourneys++
    })
    pending.add(work)
    void work.finally(() => pending.delete(work))
  }
  const remaining = start + config.seconds * 1000 - performance.now()
  if (remaining > 0 && !stopped)
    await sleep(remaining, undefined, { signal: controller.signal }).catch(
      () => {},
    )
  await Promise.all(pending)
  const elapsedMs = performance.now() - start
  const requests = [...metrics]
    .filter(([key]) => key.startsWith(phase + '/'))
    .reduce((sum, [, value]) => sum + value.count, 0)
  phaseResults.push({
    name: phase,
    elapsedMs: Math.round(elapsedMs),
    requests,
    requestsPerSecond: Number(((requests * 1000) / elapsedMs).toFixed(1)),
    scheduled: scheduled - beforeScheduled,
    dropped: dropped - beforeDropped,
  })
  if (!stopped && covered.size < 10)
    issue(phase + ': insufficient workload coverage')
}

let complete = false
try {
  const rawCookies: string[] = process.env.LOAD_COOKIES_FILE
    ? JSON.parse(await readFile(process.env.LOAD_COOKIES_FILE, 'utf8'))
    : await (async () => {
        const values: string[] = []
        for (let i = 0; i < integer('LOAD_ACCOUNTS', 10, 100); i++)
          values.push(await cookieInput(i))
        return values
      })()
  if (!Array.isArray(rawCookies) || rawCookies.length < 2)
    throw new Error('At least two distinct sessions are required')
  for (const raw of rawCookies) {
    if (typeof raw !== 'string')
      throw new Error('Cookie entries must be strings')
    const cookie = raw.trim().replace(/^cookie:\s*/i, '')
    if (!cookie || /[^\x20-\x7e]/.test(cookie))
      throw new Error('Invalid cookie characters')
    const actor = { id: '', cookie }
    const { data } = await request('session-check', '/api/me', actor)
    check(
      typeof data.id === 'string' &&
        !actors.some((existing) => existing.id === data.id),
      'sessions must belong to distinct authenticated accounts',
    )
    actor.id = data.id
    actors.push(actor)
  }
  await request('auth-config', '/api/auth-status')
  for (let i = 0; i < seedTopics; i++) {
    const topic = await createTopic(actors[i % actors.length]!)
    await createOpinion(actors[(i + 1) % actors.length]!, topic)
  }
  const hot = topics[0]!
  let sharedOpinion: Row | undefined
  for (let i = 0; i < seedOpinions; i++)
    sharedOpinion = await createOpinion(actors[(i + 1) % actors.length]!, hot)
  for (const config of stages) {
    if (stopped) break
    await stage(config, hot, sharedOpinion!.id)
  }
  if (!stopped) {
    phase = 'validation'
    const storedTopics = await pages(
      'saved-topics',
      '/api/topics?tag=' + tag,
      undefined,
      10000,
    )
    check(storedTopics.length === topicWrites, 'saved topic count mismatch')
    for (const topicId of new Set(createdOpinions.map((row) => row.topicId))) {
      const rows = await pages(
        'saved-opinions',
        '/api/topics/' + topicId + '/opinions',
        actors[0],
        10000,
      )
      const expected = createdOpinions.filter((row) => row.topicId === topicId)
      const saved = new Map(rows.map((row) => [row.id, row]))
      for (const opinion of expected)
        check(
          saved.get(opinion.id)?.authorId === opinion.authorId,
          'saved opinion missing or wrong author',
        )
      const shared = saved.get(sharedOpinion!.id)
      if (shared)
        check(
          shared.empathyCount === liked.size,
          'duplicate or missing empathy',
        )
    }
    const delivered = new Set<string>()
    for (const actor of actors) {
      const notices = await pages(
        'notice-integrity',
        '/api/notifications',
        actor,
        10000,
      )
      check(
        notices.every((row) => row.recipientId === actor.id),
        'notification isolation failed',
      )
      for (const row of notices)
        if (row.kind === 'opinion')
          delivered.add(actor.id + ':' + row.opinionId)
      await request(
        'mark-read-check',
        '/api/notifications/read',
        actor,
        'POST',
        {},
      )
      const unread = await request(
        'unread-check',
        '/api/notifications/unread-count',
        actor,
      )
      check(unread.data.count === 0, 'read notification count mismatch')
      if (liked.has(actor.id))
        await request(
          'empathy-remove',
          '/api/opinions/' + sharedOpinion!.id + '/empathy',
          actor,
          'PUT',
          { active: false },
        )
    }
    for (const opinion of createdOpinions)
      if (opinion.ownerId !== opinion.authorId) {
        check(
          delivered.has(opinion.ownerId + ':' + opinion.id),
          'notification missing',
        )
      }
    const final = await request(
      'empathy-final',
      '/api/topics/' + hot.id + '/opinions',
      actors[0],
    )
    check(final.data.topic.empathyCount === 0, 'empathy removal mismatch')
    complete = true
  }
} catch {
  if (!stopped) issue(phase + ': run could not complete')
} finally {
  const percentile = (values: number[], p: number) =>
    values.length ? Math.round(values[Math.ceil(values.length * p) - 1]!) : null
  const result = [...metrics].map(([name, value]) => {
    value.ms.sort((a, b) => a - b)
    return {
      name,
      count: value.count,
      failed: value.failed,
      statuses: value.statuses,
      p50Ms: percentile(value.ms, 0.5),
      p95Ms: percentile(value.ms, 0.95),
      p99Ms: percentile(value.ms, 0.99),
    }
  })
  const performancePassed = result
    .filter(
      (row) =>
        !row.name.startsWith('setup/') && !row.name.startsWith('validation/'),
    )
    .every((row) => {
      const limit = /write|empathy|views|mark-read/.test(row.name)
        ? writeP95
        : readP95
      return (
        row.failed / row.count <= failureLimit &&
        row.p95Ms !== null &&
        row.p95Ms <= limit
      )
    })
  const passed =
    complete &&
    !stopped &&
    !dropped &&
    !Object.keys(issues).length &&
    performancePassed
  const report = {
    run,
    target: base.origin,
    accounts: actors.length,
    complete,
    stopped,
    passed,
    scheduledJourneys: scheduled,
    droppedJourneys: dropped,
    failedJourneys,
    seedTopics,
    seedOpinions,
    thresholds: { readP95, writeP95, failureLimit },
    phases: phaseResults,
    issues,
    metrics: result,
  }
  console.log(JSON.stringify(report, null, 2))
  if (process.env.LOAD_REPORT)
    await writeFile(process.env.LOAD_REPORT, JSON.stringify(report, null, 2))
  if (!passed) process.exitCode = 1
}

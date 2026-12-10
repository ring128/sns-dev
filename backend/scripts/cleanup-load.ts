import { readLoadCookies } from './load-sessions.js'

const base = new URL(process.env.LOAD_URL || 'http://localhost:5173')
if (
  !['http:', 'https:'].includes(base.protocol) ||
  base.username ||
  base.password ||
  base.pathname !== '/' ||
  base.search ||
  base.hash
)
  throw new Error('LOAD_URL must be an HTTP(S) origin')
const run = process.env.LOAD_RUN ?? ''
if (!/^[a-f0-9]{8}-[a-f0-9]{3}$/.test(run))
  throw new Error('LOAD_RUN must be the run ID from the load test report')
const tag = 'load-' + run
const apply = process.env.LOAD_CLEANUP_APPLY === '1'
const controller = new AbortController()
process.on('SIGINT', () => controller.abort())
type Topic = { id: number; authorId: string; title: string; tags: string[] }

async function request(path: string, cookie?: string, method = 'GET') {
  const response = await fetch(new URL(path, base), {
    method,
    redirect: 'error',
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
    headers: {
      Origin: process.env.LOAD_ORIGIN || base.origin,
      ...(cookie ? { Cookie: cookie } : {}),
    },
  })
  if (!response.ok) throw new Error(method + ' ' + path + ' returned ' + response.status)
  return { data: await response.json(), cursor: response.headers.get('x-next-cursor') }
}

async function findTopics() {
  const topics: Topic[] = []
  let cursor: string | null = null
  do {
    const query = new URLSearchParams({ tag })
    if (cursor) query.set('cursor', cursor)
    const result = await request('/api/topics?' + query)
    if (!Array.isArray(result.data)) throw new Error('Invalid topic response')
    for (const topic of result.data as Topic[]) {
      if (
        !Number.isInteger(topic.id) ||
        !topic.tags?.includes(tag) ||
        !topic.title.startsWith(tag + ' topic ')
      )
        throw new Error('Unexpected topic in cleanup selection')
      topics.push(topic)
    }
    cursor = result.cursor
    if (topics.length > 100000) throw new Error('Cleanup selection is too large')
  } while (cursor)
  return topics
}

let deleted = 0
try {
  const actors = new Map<string, string>()
  for (const cookie of await readLoadCookies(controller.signal, 1)) {
    const { data } = await request('/api/me', cookie)
    if (typeof data.id !== 'string' || actors.has(data.id))
      throw new Error('Sessions must belong to distinct authenticated accounts')
    actors.set(data.id, cookie)
  }
  // Collect all pages and verify ownership before deleting the first topic.
  const topics = await findTopics()
  if (topics.some((topic) => !actors.has(topic.authorId)))
    throw new Error('Sessions for all topic authors are required; nothing was deleted')
  console.log(
    JSON.stringify({
      run,
      target: base.origin,
      apply,
      selectedTopics: topics.length,
      topicIds: topics.map((topic) => topic.id),
    }),
  )
  if (apply) {
    for (const topic of topics) {
      await request('/api/topics/' + topic.id, actors.get(topic.authorId)!, 'DELETE')
      deleted++
    }
    const remaining = await findTopics()
    if (remaining.length)
      throw new Error('Some test topics remain; stop the load test before cleanup')
  }
  console.log(JSON.stringify({ run, deletedTopics: deleted, complete: true, dryRun: !apply }))
} catch (error) {
  console.error(
    JSON.stringify({
      run,
      deletedTopics: deleted,
      complete: false,
      error: error instanceof Error ? error.message : 'Cleanup failed',
    }),
  )
  process.exitCode = 1
}

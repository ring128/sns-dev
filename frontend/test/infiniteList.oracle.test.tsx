import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { vi } from 'vitest'
import * as fc from 'fast-check'
import {
  configureOracles,
  differs,
  oracleProperty,
  pass,
  type Observation,
} from '@tanstack/oracles'
import { useInfiniteList } from '../src/lib/infiniteList'

const paths = [
  '/api/me/topics?user=A',
  '/api/me/topics?user=B',
  '/api/topics?q=old&tag=',
  '/api/topics?q=new&tag=',
] as const
type Path = (typeof paths)[number]
type Outcome = 'rows' | 'empty' | 'http-error' | 'network-error'
type Visit = { path: Path; outcome: Outcome; priority: number }
type History = Visit[]
type Row = { id: number; title: string }
type Snapshot = { items: Row[]; loading: boolean; error: string }

const property = 'list.latest-view-response'
const law = 'only the latest view may accept a response'

configureOracles({ envPrefix: 'SNS_ORACLE', registry: [property] })

function ListView({ path }: { path: string }) {
  const { items, loading, error } = useInfiniteList<Row>(path)
  return (
    <>
      <output data-items>{JSON.stringify(items)}</output>
      <output data-loading>{String(loading)}</output>
      <output data-error>{error}</output>
    </>
  )
}

function row(visit: number, path: string): Row {
  return { id: visit + 1, title: `${path} visit ${visit}` }
}

// A specification of the visible result, independent of the Hook's refs/state.
// Responses are held until all selections finish. Consecutive equal selections
// do not start another request; returning to an earlier path does.
function model(history: History): Observation[] {
  const expected: Observation[] = []
  const requests: { visit: number; entry: Visit }[] = []
  history.forEach((entry, visit) => {
    if (visit === 0 || entry.path !== history[visit - 1].path) requests.push({ visit, entry })
    expected.push({
      checkpoint: `select:${visit}`,
      value: { items: [], loading: true, error: '' },
    })
  })
  expected.push({
    checkpoint: 'requests',
    value: requests.map(({ entry }) => ({ path: entry.path, credentials: 'same-origin' })),
  })
  const latest = requests.at(-1)!.visit
  let visible: Snapshot = { items: [], loading: true, error: '' }
  for (const { visit, entry } of requests.toSorted(
    (a, b) => a.entry.priority - b.entry.priority || a.visit - b.visit,
  )) {
    if (visit === latest) {
      visible = {
        items: entry.outcome === 'rows' ? [row(visit, entry.path)] : [],
        loading: false,
        error:
          entry.outcome === 'http-error'
            ? 'rejected'
            : entry.outcome === 'network-error'
              ? 'offline'
              : '',
      }
    }
    expected.push({ checkpoint: `settle:${visit}`, value: visible })
  }
  return expected
}

async function drive(history: History, observe: (checkpoint: string, value: unknown) => void) {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  let selected = 0
  const requests: {
    visit: number
    entry: Visit
    path: string
    credentials: RequestCredentials | undefined
    resolve: (response: Response) => void
    reject: (reason: Error) => void
  }[] = []
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(
    (input, init) =>
      new Promise<Response>((resolve, reject) => {
        requests.push({
          visit: selected,
          entry: history[selected],
          path: String(input),
          credentials: init?.credentials,
          resolve,
          reject,
        })
      }),
  )
  const snapshot = (): Snapshot => ({
    items: JSON.parse(host.querySelector('[data-items]')!.textContent!),
    loading: host.querySelector('[data-loading]')!.textContent === 'true',
    error: host.querySelector('[data-error]')!.textContent!,
  })
  try {
    for (const [visit, entry] of history.entries()) {
      selected = visit
      await act(async () => root.render(<ListView path={entry.path} />))
      observe(`select:${visit}`, snapshot())
    }
    observe(
      'requests',
      requests.map(({ path, credentials }) => ({ path, credentials })),
    )
    for (const request of requests.toSorted(
      (a, b) => a.entry.priority - b.entry.priority || a.visit - b.visit,
    )) {
      await act(async () => {
        const { outcome, path } = request.entry
        if (outcome === 'network-error') request.reject(new Error('offline'))
        else {
          const body =
            outcome === 'http-error'
              ? { error: 'rejected' }
              : outcome === 'rows'
                ? [row(request.visit, path)]
                : []
          request.resolve(Response.json(body, { status: outcome === 'http-error' ? 500 : 200 }))
        }
      })
      observe(`settle:${request.visit}`, snapshot())
    }
  } finally {
    await act(async () => root.unmount())
    fetch.mockRestore()
    host.remove()
  }
}

const visit = (path: Path, outcome: Outcome, priority: number): Visit => ({
  path,
  outcome,
  priority,
})
const samePathReturn = [
  visit(paths[0], 'rows', 2),
  visit(paths[1], 'rows', 1),
  visit(paths[0], 'rows', 0),
]

oracleProperty({
  id: property,
  owns: ['src/lib/infiniteList.ts#useInfiniteList'],
  law: {
    statement: law,
    authority:
      'Account-scoped lists and search results belong to the selected view, including A→B→A.',
    limits:
      'First-page requests for non-null paths; all selections precede response settlement. Mock HTTP, actual React Hook and DOM. No server authorization or throughput claims.',
  },
  histories: {
    arbitrary: fc.array(
      fc.record({
        path: fc.constantFrom(...paths),
        outcome: fc.constantFrom<Outcome>('rows', 'empty', 'http-error', 'network-error'),
        priority: fc.integer({ min: 0, max: 7 }),
      }),
      { minLength: 1, maxLength: 8 },
    ),
    runs: 64,
    fixedSeeds: [20261211],
    fixed: [
      { name: 'empty latest page completes', history: [visit(paths[0], 'empty', 0)] },
      { name: 'A to B to A rejects first A', history: samePathReturn },
      {
        name: 'A to B to A rejects first A error',
        history: [
          visit(paths[0], 'http-error', 2),
          visit(paths[1], 'rows', 1),
          visit(paths[0], 'rows', 0),
        ],
      },
      {
        name: 'late HTTP error cannot replace search results',
        history: [visit(paths[2], 'http-error', 1), visit(paths[3], 'rows', 0)],
      },
      {
        name: 'late network error cannot replace an empty page',
        history: [visit(paths[0], 'network-error', 1), visit(paths[1], 'empty', 0)],
      },
      {
        name: 'unchanged path does not refetch',
        history: [visit(paths[0], 'rows', 0), visit(paths[0], 'empty', 1)],
      },
      {
        name: 'latest error remains after old success',
        history: [visit(paths[0], 'rows', 1), visit(paths[1], 'http-error', 0)],
      },
    ],
  },
  model,
  driver: drive,
  check: (_history, trace, expected) =>
    differs(
      'visible list',
      law,
      trace,
      expected,
      'visible state or requests violate view isolation',
    ) ?? pass,
  calibrations: [
    {
      name: 'detect accepting the first A after returning to A',
      law,
      history: { fixed: 'A to B to A rejects first A' },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === 'settle:0'
            ? {
                ...observation,
                value: { items: [row(0, paths[0])], loading: false, error: '' },
              }
            : observation,
        ),
    },
    {
      name: 'detect a stale error clearing current results',
      law,
      history: { fixed: 'late HTTP error cannot replace search results' },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === 'settle:0'
            ? { ...observation, value: { items: [], loading: false, error: 'rejected' } }
            : observation,
        ),
    },
  ],
})

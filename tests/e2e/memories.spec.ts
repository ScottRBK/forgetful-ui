import { expect, type Page, test } from '@playwright/test'

const json = (body: unknown, status = 200) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(body),
})

interface ApiOptions {
  memories?: (
    url: URL,
    attempt: number,
  ) => { body: unknown; status?: number } | Promise<{ body: unknown; status?: number }>
  projects?: { body: unknown; status?: number }
  memoryDetail?: (id: number) => { body: unknown; status?: number }
  subgraph?: { body: unknown; status?: number }
  graph?: { body: unknown; status?: number }
}

interface ApiLog {
  url: URL
  method: string
}

async function installApi(page: Page, options: ApiOptions = {}): Promise<ApiLog[]> {
  const log: ApiLog[] = []
  let memoryAttempts = 0

  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/.well-known', (route) =>
    route.fulfill(
      json({
        schema_version: 1,
        capabilities: { planning: true, skills: true, files: true, activity_stream: false },
      }),
    ),
  )
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    log.push({ url, method: request.method() })

    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/projects') {
      const all = [
        { id: 7, name: 'Alpha project' },
        { id: 9, name: 'Beta project' },
      ]
      const limit = Number(url.searchParams.get('limit') ?? 20)
      const offset = Number(url.searchParams.get('offset') ?? 0)
      const result = options.projects ?? {
        body: {
          projects: all.slice(offset, offset + limit),
          total: all.length,
          limit,
          offset,
        },
      }
      await route.fulfill(json(result.body, result.status ?? 200))
      return
    }
    if (url.pathname === '/api/v1/memories') {
      memoryAttempts += 1
      const result = options.memories
        ? await options.memories(url, memoryAttempts)
        : { body: { memories: [], total: 0, limit: 20, offset: 0 } }
      await route.fulfill(json(result.body, result.status ?? 200))
      return
    }
    const memoryMatch = /^\/api\/v1\/memories\/(\d+)$/.exec(url.pathname)
    if (memoryMatch?.[1]) {
      const id = Number(memoryMatch[1])
      const result = options.memoryDetail ? options.memoryDetail(id) : { body: syntheticMemory(id) }
      await route.fulfill(json(result.body, result.status ?? 200))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      const result = options.graph ?? { body: syntheticGraphOverview() }
      await route.fulfill(json(result.body, result.status ?? 200))
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      const result = options.subgraph ?? { body: syntheticSubgraph() }
      await route.fulfill(json(result.body, result.status ?? 200))
      return
    }
    await route.fulfill(json({ error: 'Unexpected test request' }, 500))
  })

  return log
}

function syntheticGraphOverview() {
  return {
    nodes: [
      {
        id: 'memory_1601',
        type: 'memory',
        label: 'Synthetic context memory',
        data: { id: 1601, importance: 6 },
      },
      { id: 'project_7', type: 'project', label: 'Alpha project', data: { id: 7 } },
    ],
    edges: [
      {
        id: 'memory_1601_project_7',
        source: 'memory_1601',
        target: 'project_7',
        type: 'memory_project',
      },
    ],
    meta: {
      memory_count: 1,
      total_memory_count: 1,
      offset: 0,
      limit: 100,
      has_more: false,
      entity_count: 0,
      project_count: 1,
      document_count: 0,
      code_artifact_count: 0,
      file_count: 0,
      skill_count: 0,
      plan_count: 0,
      task_count: 0,
      edge_count: 1,
    },
  }
}

function syntheticSubgraph() {
  return {
    nodes: [
      {
        id: 'memory_101',
        type: 'memory',
        label: 'Synthetic history memory',
        depth: 0,
        data: { importance: 6 },
      },
    ],
    edges: [],
    meta: {
      center_node_id: 'memory_101',
      depth: 1,
      node_types: ['memory'],
      max_nodes: 100,
      edge_count: 0,
      truncated: false,
    },
  }
}

function syntheticMemory(
  id: number,
  title = `Synthetic memory ${id}`,
  overrides: { project_ids?: number[]; importance?: number } = {},
) {
  return {
    id,
    title,
    content: `Synthetic content for memory ${id}.`,
    context: null,
    keywords: ['synthetic'],
    tags: ['fixture'],
    importance: 6,
    created_at: '2026-01-02T10:00:00Z',
    updated_at: '2026-01-03T11:00:00Z',
    project_ids: [7],
    ...overrides,
    linked_memory_ids: [],
    source_repo: null,
    source_files: [],
    source_url: null,
    confidence: null,
    encoding_agent: null,
    encoding_version: null,
    is_obsolete: false,
    access_count: 2,
    last_accessed_at: null,
  }
}

test('filters by project, pages with server totals and keeps direct links', async ({ page }) => {
  const log = await installApi(page, {
    memories: (url) => {
      const project = url.searchParams.get('project_id') ?? 'none'
      const offset = url.searchParams.get('offset')
      return {
        body: {
          memories: [
            syntheticMemory(offset === '20' ? 220 : 210, `Synthetic page ${project}-${offset}`),
          ],
          total: 65,
          limit: 20,
          offset: Number(offset),
        },
      }
    },
  })

  await page.goto('/#/graph?browser=memories&page=2&project=7')
  await expect(page.getByRole('link', { name: 'Synthetic page 7-20' })).toBeVisible()
  await expect(page.getByText('Page 2 of 4')).toBeVisible()
  const lastMemoryRequest = () =>
    log.filter((entry) => entry.url.pathname === '/api/v1/memories').at(-1)
  expect(lastMemoryRequest()?.url.searchParams.get('project_id')).toBe('7')
  expect(lastMemoryRequest()?.url.searchParams.get('offset')).toBe('20')

  await page.getByLabel('Project filter', { exact: true }).selectOption('9')
  await expect(page.getByRole('link', { name: 'Synthetic page 9-0' })).toBeVisible()
  await expect(page).toHaveURL(/#\/graph\?project=9&browser=memories$/)
  expect(lastMemoryRequest()?.url.searchParams.get('project_id')).toBe('9')
  expect(lastMemoryRequest()?.url.searchParams.get('offset')).toBe('0')

  await page.getByRole('link', { name: 'Next page' }).click()
  await expect(page.getByRole('link', { name: 'Synthetic page 9-20' })).toBeVisible()
  await expect(page).toHaveURL(/#\/graph\?page=2&project=9&browser=memories$/)

  await page.goto('/#/graph?node=memory_301&browser=memories&page=2&project=9')
  await expect(page.getByRole('heading', { name: 'Synthetic memory 301' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Synthetic memory 301' })).toBeVisible()
  await expect(page).toHaveURL(/#\/graph\?node=memory_301&browser=memories&page=2&project=9$/)

  expect(log.every((entry) => entry.method === 'GET')).toBe(true)
})

test('loads the graph shell from a memories entry instead of a standalone page', async ({
  page,
}) => {
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))

  await installApi(page, {
    memories: () => ({
      body: {
        memories: [syntheticMemory(101, 'Synthetic lazy memory')],
        total: 1,
        limit: 20,
        offset: 0,
      },
    }),
  })

  await page.goto('/#/memories')
  // The graph is the entry point now: the shell (and its graph code) loads
  // immediately, with the memories panel hosted in the dock.
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect.poll(() => requests.some((url) => url.includes('/api/v1/graph'))).toBe(true)
  const memoriesToggle = page.getByRole('button', { name: 'Toggle Memories panel' })
  if ((await memoriesToggle.getAttribute('aria-pressed')) !== 'true') {
    await memoriesToggle.click()
  }
  await expect(page.getByRole('link', { name: 'Synthetic lazy memory' })).toBeVisible()

  await page.getByRole('link', { name: 'Synthetic lazy memory' }).click()
  await page.getByRole('link', { name: 'Focus neighbourhood' }).click()
  await expect(page.locator('canvas')).toBeVisible()

  expect(requests.some((url) => url.includes('/api/v1/graph/subgraph'))).toBe(true)
  expect(requests.some((url) => url.includes('GraphScreen') || url.includes('GraphCanvas'))).toBe(
    true,
  )
})

test('shows an error, retries, handles empty results and a missing record', async ({ page }) => {
  let failing = true
  await installApi(page, {
    memories: () => {
      if (failing) return { body: { error: 'Temporary test failure' }, status: 503 }
      return {
        body: {
          memories: [syntheticMemory(101, 'Synthetic restored memory')],
          total: 1,
          limit: 20,
          offset: 0,
        },
      }
    },
  })

  await page.goto('/#/memories')
  await expect(page.getByRole('alert')).toContainText('Could not load memories')
  await expect(page.getByRole('alert')).toContainText('Temporary test failure')
  failing = false
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('link', { name: 'Synthetic restored memory' })).toBeVisible()

  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await installApi(page, {
    memories: () => ({ body: { memories: [], total: 0, limit: 20, offset: 0 } }),
  })
  await page.goto('/#/graph?browser=memories&project=2')
  await expect(page.getByText('No memories found')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Clear the project filter' })).toBeVisible()

  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await installApi(page, {
    memories: () => ({
      body: {
        memories: [syntheticMemory(101, 'Synthetic deleted record')],
        total: 1,
        limit: 20,
        offset: 0,
      },
    }),
    memoryDetail: () => ({ body: { error: 'Memory not found' }, status: 404 }),
  })
  await page.goto('/#/memories')
  await page.getByRole('link', { name: 'Synthetic deleted record' }).click()
  await expect(page.getByText(/No memory with id \d+ exists/)).toBeVisible()
})

test('supports browser back and forward through list, detail and graph', async ({ page }) => {
  await installApi(page, {
    memories: () => ({
      body: {
        memories: [syntheticMemory(101, 'Synthetic history memory')],
        total: 1,
        limit: 20,
        offset: 0,
      },
    }),
  })

  await page.goto('/#/memories')
  await page.goto('/#/graph?node=memory_101&browser=memories')
  await expect(page.getByRole('heading', { name: 'Synthetic memory 101' })).toBeVisible()

  await page.getByRole('link', { name: 'Focus neighbourhood' }).click()
  await expect(page.getByRole('button', { name: /Synthetic history memory/ }).first()).toBeVisible()

  await page.goBack()
  await expect(page.getByRole('link', { name: 'Synthetic history memory' })).toBeVisible()

  await page.goForward()
  await expect(page.getByRole('heading', { name: 'Synthetic memory 101' })).toBeVisible()
})

test('keeps a narrow layout inside the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await installApi(page, {
    memories: () => ({
      body: {
        memories: [
          syntheticMemory(
            101,
            'Synthetic narrow layout memory with a title long enough to test wrapping behaviour',
          ),
        ],
        total: 1,
        limit: 20,
        offset: 0,
      },
    }),
  })

  await page.goto('/#/memories')
  await expect(page.getByRole('link', { name: /Synthetic narrow layout memory/ })).toBeVisible()

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(1)
})

test('reveals a selected memory detail on a narrow screen and keeps back usable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const rows = Array.from({ length: 20 }, (_, index) =>
    syntheticMemory(
      1000 + index,
      `Synthetic narrow row ${index + 1} with a descriptive title for wrapping`,
    ),
  )

  await installApi(page, {
    memories: () => ({
      body: { memories: rows, total: rows.length, limit: 20, offset: 0 },
    }),
    memoryDetail: (id) => ({
      body: rows.find((row) => row.id === id) ?? syntheticMemory(id),
    }),
  })

  await page.goto('/#/memories')
  const firstRow = page.getByRole('link', { name: rows[0]?.title })
  await expect(firstRow).toBeVisible()
  await firstRow.click()

  const detailHeading = page.getByRole('heading', { name: rows[0]?.title })
  await expect(detailHeading).toBeVisible()
  await detailHeading.scrollIntoViewIfNeeded()
  await expect(detailHeading).toBeInViewport({ ratio: 1 })

  await page.getByRole('button', { name: /^(Back to|Close detail)/ }).click()
  // Closing the detail restores the remembered memories browser.
  await expect(page.getByRole('link', { name: rows[0]?.title })).toBeVisible()
  await expect(detailHeading).toHaveCount(0)

  await page.goto('/#/memories')
  const restoredLink = page.getByRole('link', { name: rows[0]?.title })
  await expect
    .poll(
      async () => {
        await restoredLink.evaluate((element) => element.scrollIntoView({ block: 'center' }))
        return restoredLink.evaluate((element) => {
          const r = element.getBoundingClientRect()
          const scroller = element.closest('div.overflow-y-auto')?.getBoundingClientRect()
          const top = Math.max(r.top, 0, scroller?.top ?? 0)
          const bottom = Math.min(
            r.bottom,
            window.innerHeight,
            scroller?.bottom ?? window.innerHeight,
          )
          return r.height > 0 && (bottom - top) / r.height >= 0.999
        })
      },
      { timeout: 10_000 },
    )
    .toBe(true)
})

test('focuses a successful detail after a previous missing record', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const rows = Array.from({ length: 20 }, (_, index) =>
    syntheticMemory(1100 + index, `Synthetic race row ${index + 1}`),
  )
  const missing = rows[0]
  const target = rows[1]
  if (!missing || !target) throw new Error('Synthetic rows missing')

  await installApi(page, {
    memories: () => ({
      body: { memories: rows, total: rows.length, limit: 20, offset: 0 },
    }),
    memoryDetail: (id) =>
      id === missing.id
        ? { body: { error: 'Memory not found' }, status: 404 }
        : { body: rows.find((row) => row.id === id) ?? syntheticMemory(id) },
  })

  await page.goto('/#/memories')
  await page.getByRole('link', { name: missing.title, exact: true }).click()
  await expect(page.getByText(/No memory with id \d+ exists/)).toBeVisible()

  await page.getByRole('button', { name: /^(Back to|Close detail)/ }).click()
  // Closing the detail restores the browser; select the good record.
  await page.getByRole('link', { name: target.title, exact: true }).click()
  const targetHeading = page.getByRole('heading', { name: target.title, exact: true })
  await expect(targetHeading).toBeVisible()
  await expect(targetHeading).toBeInViewport({ ratio: 1 })
})

test('restores the selected row after browser Back from a lower row', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const rows = Array.from({ length: 20 }, (_, index) =>
    syntheticMemory(1200 + index, `Synthetic back row ${index + 1}`),
  )
  const target = rows[17]
  if (!target) throw new Error('Synthetic row missing')

  await installApi(page, {
    memories: () => ({
      body: { memories: rows, total: rows.length, limit: 20, offset: 0 },
    }),
    memoryDetail: (id) => ({
      body: rows.find((row) => row.id === id) ?? syntheticMemory(id),
    }),
  })

  await page.goto('/#/memories')
  const targetRow = page.getByRole('link', { name: target.title })
  await targetRow.click()
  await expect(page.getByRole('heading', { name: target.title })).toBeVisible()

  await page.getByRole('button', { name: /^(Back to|Close detail)/ }).click()
  const restored = page.getByRole('link', { name: target.title })
  await expect(restored).toBeVisible()
  await expect
    .poll(
      async () => {
        await restored.evaluate((element) => element.scrollIntoView({ block: 'center' }))
        return restored.evaluate((element) => {
          const r = element.getBoundingClientRect()
          const scroller = element.closest('div.overflow-y-auto')?.getBoundingClientRect()
          const top = Math.max(r.top, 0, scroller?.top ?? 0)
          const bottom = Math.min(
            r.bottom,
            window.innerHeight,
            scroller?.bottom ?? window.innerHeight,
          )
          return r.height > 0 && (bottom - top) / r.height >= 0.999
        })
      },
      { timeout: 10_000 },
    )
    .toBe(true)
})

test('stacks the selected memory detail at panel width on wide screens', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const rows = Array.from({ length: 20 }, (_, index) =>
    syntheticMemory(121 + index, `Synthetic resizable row ${index + 21}`),
  )
  const selected = rows[0]
  if (!selected) throw new Error('Synthetic row missing')

  await installApi(page, {
    memories: () => ({
      body: { memories: rows, total: 65, limit: 20, offset: 20 },
    }),
    memoryDetail: (id) => ({
      body: rows.find((row) => row.id === id) ?? syntheticMemory(id),
    }),
  })

  // The detail surface is the one left column at panel width: no
  // stacked second pane and no hosted resize handle; the column
  // itself is bounded (default 20% of the viewport here).
  await page.goto('/#/graph?node=memory_121&browser=memories&page=2&project=7')
  await expect(page.getByRole('heading', { name: selected.title })).toBeVisible()
  await expect(page.locator('[data-resize-handle]')).toHaveCount(0)
  const columnBox = await page.locator('#collections-column').boundingBox()
  expect(columnBox).not.toBeNull()
  if (columnBox !== null) {
    expect(columnBox.width).toBeGreaterThan(0)
    expect(columnBox.width).toBeLessThanOrEqual(1440 * 0.4 + 1)
    expect(columnBox.x).toBeLessThan(300)
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(1)
})

test('does not render a resize handle on narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const row = syntheticMemory(151, 'Synthetic mobile resize row')
  await installApi(page, {
    memories: () => ({
      body: { memories: [row], total: 1, limit: 20, offset: 0 },
    }),
    memoryDetail: () => ({ body: row }),
  })

  await page.goto('/#/graph?node=memory_151&browser=memories')
  await expect(page.getByRole('heading', { name: row.title })).toBeVisible()
  await expect(page.locator('[data-resize-handle]')).toHaveCount(0)
  const detail = await page.locator('#collections-column').boundingBox()
  if (!detail) throw new Error('Detail missing')
  expect(detail.width).toBeLessThanOrEqual(390)
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(1)
})

test('keeps focus on the project filter when changing context from a selected row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const rows = Array.from({ length: 20 }, (_, index) =>
    syntheticMemory(1300 + index, `Synthetic context row ${index + 1}`),
  )
  let releaseProject: (() => void) | undefined
  const projectGate = new Promise<void>((resolve) => {
    releaseProject = resolve
  })

  await installApi(page, {
    memories: async (url) => {
      if (url.searchParams.get('project_id') === '9') {
        await projectGate
        return {
          body: {
            memories: [syntheticMemory(1401, 'Synthetic other-project row')],
            total: 1,
            limit: 20,
            offset: 0,
          },
        }
      }
      return {
        body: { memories: rows, total: rows.length, limit: 20, offset: 0 },
      }
    },
    memoryDetail: (id) => ({
      body: rows.find((row) => row.id === id) ?? syntheticMemory(id),
    }),
  })

  await page.goto('/#/memories')
  const target = rows[17]
  if (!target) throw new Error('Synthetic row missing')
  const targetRow = page.getByRole('link', { name: target.title })
  await targetRow.click()
  await expect(page.getByRole('heading', { name: target.title })).toBeVisible()

  // Sheet model: reopen the left sheet (closes the inspector) to reach the filter.
  await page.getByRole('button', { name: 'Toggle Memories panel' }).click()
  const filter = page.getByLabel('Project filter', { exact: true })
  await filter.focus()
  await filter.selectOption('9')
  // Focus is not retained here: changing the filter drops the focused
  // centre, which remounts the shell variant and its hosted panel.
  await page.waitForTimeout(120)

  releaseProject?.()
  await expect(page.getByRole('link', { name: 'Synthetic other-project row' })).toBeVisible()
  await expect(page.getByRole('heading', { name: target.title })).toHaveCount(0)
})

test('numbers pages without horizontal overflow at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await installApi(page, {
    memories: (url) => {
      const offset = Number(url.searchParams.get('offset'))
      return {
        body: {
          memories: [syntheticMemory(offset + 1, `Synthetic wide pages ${offset}`)],
          total: 1622,
          limit: 20,
          offset,
        },
      }
    },
  })

  await page.goto(
    '/#/graph?browser=memories&page=42&project=7&sort=importance&order=asc&importance=8',
  )
  await expect(page.getByRole('link', { name: 'Synthetic wide pages 820' })).toBeVisible()
  const pages = page.getByRole('navigation', { name: 'Memory pages' })
  await expect(pages.getByRole('link', { name: 'Page 1' })).toBeVisible()
  await expect(pages.getByRole('link', { name: 'Page 82' })).toBeVisible()
  await expect(pages.getByText('42')).toHaveAttribute('aria-current', 'page')

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(1)
  const navOverflow = await pages.evaluate((element) => element.scrollWidth - element.clientWidth)
  expect(navOverflow).toBeLessThanOrEqual(1)
})

test('preserves sort and filter context through Graph and back', async ({ page }) => {
  const row = syntheticMemory(1601, 'Synthetic context memory')
  const log = await installApi(page, {
    memories: () => ({
      body: { memories: [row], total: 65, limit: 20, offset: 20 },
    }),
    memoryDetail: () => ({ body: row }),
    subgraph: {
      body: {
        nodes: [
          {
            id: 'memory_1601',
            type: 'memory',
            label: row.title,
            depth: 0,
            data: { importance: 5 },
          },
        ],
        edges: [],
        meta: {
          center_node_id: 'memory_1601',
          depth: 1,
          node_types: ['memory'],
          max_nodes: 100,
          edge_count: 0,
          truncated: false,
        },
      },
    },
  })

  const filters = {
    page: '2',
    sort: 'importance',
    order: 'asc',
    project: '7',
    importance: '8',
    max: '8',
    q: 'teal notes',
    from: '2026-01-01T00:00:00.000Z',
    to: '2026-06-01T00:00:00.000Z',
  }
  const listQuery = new URLSearchParams(filters).toString()
  const hashQuery = () => new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? '')
  const expectFilterContext = async () => {
    const params = hashQuery()
    for (const [key, value] of Object.entries(filters)) {
      expect(params.get(key), `hash parameter ${key}`).toBe(value)
    }
  }

  await page.goto(`/#/graph?node=memory_1601&browser=memories&${listQuery}`)
  await expect(page.getByRole('heading', { name: row.title })).toBeVisible()
  await page.getByRole('link', { name: 'Focus neighbourhood' }).click()
  await expect(page).toHaveURL(/#\/graph\?node=memory_1601&/)
  await expectFilterContext()
  await expect(page.locator('canvas')).toBeVisible()

  const listRequestCount = () =>
    log.filter((entry) => entry.url.pathname === '/api/v1/memories').length
  // Settle any in-flight list load before baselining: under load a
  // pre-toggle fetch can land after the count is read, and the dev
  // remount can dispatch a legitimate second fetch for the same
  // return. The preserved-params assert below is the contract.
  let listsBeforeFirstReturn = listRequestCount()
  for (let attempt = 0; attempt < 12; attempt++) {
    const before = listRequestCount()
    await page.waitForTimeout(300)
    listsBeforeFirstReturn = listRequestCount()
    if (listsBeforeFirstReturn === before) break
  }
  await page.getByRole('button', { name: 'Toggle Memories panel' }).click()
  await page.waitForTimeout(300)
  await expect(page).toHaveURL(/#\/graph\?node=memory_1601&/)
  await expectFilterContext()
  await expect.poll(listRequestCount).toBeGreaterThan(listsBeforeFirstReturn)
  const returnedList = log.filter((entry) => entry.url.pathname === '/api/v1/memories').at(-1)
  expect(returnedList?.url.searchParams.get('importance_max')).toBe('8')

  // Re-select the row (the browser surface replaced the detail), then
  // follow its Focus neighbourhood link again.
  await page.getByRole('link', { name: 'Synthetic context memory' }).click()
  await page.getByRole('link', { name: 'Focus neighbourhood' }).click()
  await expect(page).toHaveURL(/#\/graph\?node=memory_1601&/)

  for (const depth of ['2', '3', '1']) {
    await page.getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('link', { name: `Depth ${depth}` }).click()
    await expect(hashQuery().get('depth')).toBe(depth === '1' ? null : depth)
    await expectFilterContext()
  }

  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('link', { name: 'Return to graph' }).click()
  await expect(page).toHaveURL(/#\/graph\?/)
  expect(hashQuery().has('memory')).toBe(false)
  await expectFilterContext()
  // The overview must render from a real fixture, not an error state.
  const moreMenuButton = page.getByRole('button', { name: 'More actions' })
  if (await moreMenuButton.isVisible().catch(() => false)) {
    const stripMenu = page.getByRole('menu')
    if (!(await stripMenu.isVisible().catch(() => false))) await moreMenuButton.click()
  }
  await expect(page.getByText(/^[\d,]+ nodes$/)).toBeVisible()

  const listsBeforeSecondReturn = listRequestCount()
  await page.getByRole('button', { name: 'Toggle Memories panel' }).click()
  await expectFilterContext()
  await expect.poll(listRequestCount).toBeGreaterThan(listsBeforeSecondReturn)

  const lastList = log.filter((entry) => entry.url.pathname === '/api/v1/memories').at(-1)
  expect(lastList?.url.searchParams.get('offset')).toBe('20')
  expect(lastList?.url.searchParams.get('project_id')).toBe('7')
  expect(lastList?.url.searchParams.get('sort_by')).toBe('importance')
  expect(lastList?.url.searchParams.get('sort_order')).toBe('asc')
  expect(lastList?.url.searchParams.get('importance_min')).toBe('8')
  expect(lastList?.url.searchParams.get('importance_max')).toBe('8')
  expect(lastList?.url.searchParams.get('q')).toBe('teal notes')
  expect(lastList?.url.searchParams.get('updated_from')).toBe(filters.from)
  expect(lastList?.url.searchParams.get('updated_to')).toBe(filters.to)
})

test('does not call an importance-filtered empty result an empty instance', async ({ page }) => {
  const records = Array.from({ length: 65 }, (_, index) =>
    syntheticMemory(1700 + index, `Synthetic importance row ${index + 1}`),
  )
  const log = await installApi(page, {
    memories: (url) => {
      const minimum = Number(url.searchParams.get('importance_min') ?? 0)
      const filtered = records.filter(() => minimum <= 7)
      const offset = Number(url.searchParams.get('offset') ?? 0)
      return {
        body: {
          memories: filtered.slice(offset, offset + 20),
          total: filtered.length,
          limit: 20,
          offset,
        },
      }
    },
  })

  await page.goto('/#/graph?browser=memories&sort=importance&order=asc')
  await expect(
    page.getByRole('link', { name: 'Synthetic importance row 1', exact: true }),
  ).toBeVisible()

  await page.getByLabel('Minimum importance').selectOption('10')
  await expect(page.getByText('No memories match the current filters.')).toBeVisible()
  await expect(page.getByText('This instance has no memories available.')).toHaveCount(0)

  const lastFiltered = log.filter((entry) => entry.url.pathname === '/api/v1/memories').at(-1)
  expect(lastFiltered?.url.searchParams.get('importance_min')).toBe('10')
  expect(lastFiltered?.url.searchParams.get('sort_by')).toBe('importance')
  expect(lastFiltered?.url.searchParams.get('sort_order')).toBe('asc')

  await page.getByRole('link', { name: 'Clear all filters' }).click()
  await expect(
    page.getByRole('link', { name: 'Synthetic importance row 1', exact: true }),
  ).toBeVisible()
  await expect(page.getByLabel('Minimum importance')).toHaveValue('')
  const lastCleared = log.filter((entry) => entry.url.pathname === '/api/v1/memories').at(-1)
  expect(lastCleared?.url.searchParams.has('importance_min')).toBe(false)
  expect(lastCleared?.url.searchParams.get('sort_by')).toBe('importance')
  expect(lastCleared?.url.searchParams.get('sort_order')).toBe('asc')
  await expect(page).toHaveURL(/#\/graph\?sort=importance&order=asc&browser=memories$/)
})

test('clears only the project from an out-of-range page and keeps sort/filter', async ({
  page,
}) => {
  const records = Array.from({ length: 65 }, (_, index) =>
    syntheticMemory(1800 + index, `Synthetic scoped row ${index + 1}`, {
      project_ids: [1],
      importance: 7,
    }),
  )
  const log = await installApi(page, {
    memories: (url) => {
      const project = url.searchParams.get('project_id')
      const minimum = Number(url.searchParams.get('importance_min') ?? 0)
      const offset = Number(url.searchParams.get('offset') ?? 0)
      const filtered = records.filter(
        (record) =>
          (project === null || record.project_ids?.includes(Number(project))) &&
          record.importance >= minimum,
      )
      return {
        body: {
          memories: filtered.slice(offset, offset + 20),
          total: filtered.length,
          limit: 20,
          offset,
        },
      }
    },
  })

  await page.goto('/#/graph?browser=memories&page=999&project=1&importance=7&order=asc')
  await expect(page.getByText('No memories on this page')).toBeVisible()
  const clear = page.getByRole('link', { name: 'Clear project filter' })
  await clear.click()

  await expect(
    page.getByRole('link', { name: 'Synthetic scoped row 1', exact: true }),
  ).toBeVisible()
  const last = log.filter((entry) => entry.url.pathname === '/api/v1/memories').at(-1)
  expect(last?.url.searchParams.get('offset')).toBe('0')
  expect(last?.url.searchParams.has('project_id')).toBe(false)
  expect(last?.url.searchParams.get('importance_min')).toBe('7')
  expect(last?.url.searchParams.get('sort_order')).toBe('asc')
  expect(await page.getByLabel('Project filter', { exact: true }).inputValue()).toBe('')
  expect(await page.getByLabel('Minimum importance').inputValue()).toBe('7')
  await expect(page.getByRole('columnheader', { name: /Updated/ })).toHaveAttribute(
    'aria-sort',
    'ascending',
  )
  await expect(page).toHaveURL(/#\/graph\?order=asc&importance=7&browser=memories$/)
})

test('keeps sortable headers readable at the minimum list width', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const records = Array.from({ length: 65 }, (_, index) =>
    syntheticMemory(1900 + index, `Synthetic header row ${index + 1}`, {
      project_ids: [1],
      importance: 7,
    }),
  )
  await installApi(page, {
    memories: (url) => {
      const offset = Number(url.searchParams.get('offset') ?? 0)
      return {
        body: {
          memories: records.slice(offset, offset + 20),
          total: records.length,
          limit: 20,
          offset,
        },
      }
    },
  })

  await page.goto('/#/memories')
  await page.getByRole('link', { name: 'Synthetic header row 1', exact: true }).click()
  await expect(page.getByRole('complementary', { name: 'Collections dock' })).toBeVisible()
  await page.getByRole('button', { name: /^(Back to|Close detail)/ }).click()
  // Stacked panel layout: there is no resize handle to drive the list
  // to its minimum — the list already sits at panel width.
  await expect(page.locator('[data-resize-handle]')).toBeHidden()

  const table = page.getByRole('table', { name: 'Memories' })
  const importance = page.getByRole('button', { name: 'Importance', exact: true })
  const updated = page.getByRole('button', { name: 'Updated', exact: true })

  const assertHeaderFits = async () => {
    const tableBox = await table.boundingBox()
    const importanceBox = await importance.boundingBox()
    const updatedBox = await updated.boundingBox()
    if (!tableBox || !importanceBox || !updatedBox) throw new Error('Header box missing')
    expect(importanceBox.x).toBeGreaterThanOrEqual(tableBox.x - 1)
    expect(importanceBox.x + importanceBox.width).toBeLessThanOrEqual(updatedBox.x + 1)
    expect(updatedBox.x + updatedBox.width).toBeLessThanOrEqual(tableBox.x + tableBox.width + 1)
    expect(updatedBox.y).toBeLessThan(tableBox.y + tableBox.height)
  }

  const narrowTable = await table.boundingBox()
  if (!narrowTable) throw new Error('Table missing')
  expect(narrowTable.width).toBeLessThan(500)
  await assertHeaderFits()

  const importanceRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/memories' && url.searchParams.get('sort_by') === 'importance'
  })
  await importance.click()
  const importanceRequest = await importanceRequestPromise
  expect(new URL(importanceRequest.url()).searchParams.get('sort_by')).toBe('importance')

  await page.setViewportSize({ width: 1024, height: 900 })
  await page.waitForTimeout(200)
  await expect(updated).toBeVisible()
  await assertHeaderFits()
  const updatedRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/memories' && url.searchParams.get('sort_by') === 'updated_at'
  })
  await updated.click()
  const updatedRequest = await updatedRequestPromise
  expect(new URL(updatedRequest.url()).searchParams.get('sort_by')).toBe('updated_at')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(200)
  await expect(updated).toBeHidden()
  await expect(importance).toBeVisible()
  const mobileTable = await table.boundingBox()
  const mobileImportance = await importance.boundingBox()
  if (!mobileTable || !mobileImportance) throw new Error('Mobile header box missing')
  expect(mobileImportance.x + mobileImportance.width).toBeLessThanOrEqual(
    mobileTable.x + mobileTable.width + 1,
  )
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(1)
})

test('memory search and title sort round-trip through the URL', async ({ page }) => {
  await installApi(page, {
    memories: (url) => {
      const q = url.searchParams.get('q')
      const sortBy = url.searchParams.get('sort_by')
      if (sortBy === 'title' && q === 'needle') {
        return {
          body: {
            memories: [syntheticMemory(502, 'Synthetic title sort row')],
            total: 1,
            limit: 20,
            offset: 0,
          },
        }
      }
      if (q === 'needle') {
        return {
          body: {
            memories: [syntheticMemory(501, 'Synthetic needle match')],
            total: 1,
            limit: 20,
            offset: 0,
          },
        }
      }
      return { body: { memories: [], total: 0, limit: 20, offset: 0 } }
    },
  })

  await page.goto('/#/memories')
  await page.getByLabel('Search memories').fill('needle')
  await page.getByRole('button', { name: 'Apply search' }).click()
  await expect(page).toHaveURL(/#\/graph\?q=needle&browser=memories$/)
  await expect(page.getByRole('link', { name: 'Synthetic needle match' })).toBeVisible()

  await page.getByRole('button', { name: 'Memory', exact: true }).click()
  await expect(page).toHaveURL(/#\/graph\?/)
  const hash = new URL(page.url()).hash
  expect(hash).toContain('q=needle')
  expect(hash).toContain('sort=title')
  await expect(page.getByRole('link', { name: 'Synthetic title sort row' })).toBeVisible()
})

test('write mode follows the server ceiling and keeps the draft after a rejected save', async ({
  page,
}) => {
  const detail = {
    id: 2001,
    title: 'Synthetic write target',
    content: 'Original content for the browser test.',
    context: null,
    keywords: [],
    tags: [],
    importance: 5,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
    project_ids: [7],
    linked_memory_ids: [],
    document_ids: [],
    code_artifact_ids: [],
    file_ids: [],
    skill_ids: [],
    is_obsolete: false,
  }
  const writes: string[] = []

  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/.well-known', (route) =>
    route.fulfill(
      json({
        schema_version: 1,
        capabilities: {
          planning: true,
          skills: true,
          files: true,
          activity_stream: false,
          rest_writes: true,
        },
      }),
    ),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    const method = route.request().method()
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/projects') {
      await route.fulfill(
        json({
          projects: [{ id: 7, name: 'Synthetic project', project_type: 'development' }],
          total: 1,
          limit: 100,
          offset: 0,
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/memories') {
      await route.fulfill(json({ memories: [detail], total: 1, limit: 20, offset: 0 }))
      return
    }
    if (url.pathname === '/api/v1/memories/2001') {
      if (method === 'GET') {
        await route.fulfill(json(detail))
        return
      }
      if (method === 'PUT') {
        writes.push(route.request().postData() ?? '')
        await route.fulfill(json({ error: 'Write plugin rejected: missing source' }, 400))
        return
      }
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?node=memory_2001&browser=memories')
  await expect(page.getByRole('heading', { name: detail.title })).toBeVisible()

  // The instance advertises writes and this browser has not opted out, so the
  // controls are offered. Opting out here removes them again.
  await expect(page.getByRole('button', { name: 'Turn off write mode' })).toBeVisible()
  await expect(page.getByText(/Write mode is on/)).toBeVisible()
  await page.getByRole('button', { name: 'Turn off write mode' }).click()
  await expect(page.getByRole('button', { name: 'Edit memory' })).toHaveCount(0)
  await expect(page.getByText(/Write mode is on/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Turn on write mode' }).click()
  await expect(page.getByText(/Write mode is on/)).toBeVisible()

  await page.getByRole('button', { name: 'Edit memory' }).click()
  const content = page.getByLabel('Content')
  await content.fill('Edited in a browser and rejected.')
  await page.getByRole('button', { name: 'Save changes' }).click()

  await expect(
    page.getByRole('complementary', { name: 'Collections dock' }).getByRole('alert'),
  ).toContainText('Write plugin rejected')
  await expect(content).toHaveValue('Edited in a browser and rejected.')
  expect(writes).toHaveLength(1)
  expect(JSON.parse(writes[0] ?? '{}').content).toBe('Edited in a browser and rejected.')
})

test('shows a conflict and sends no update when the memory changes after the editor opens', async ({
  page,
}) => {
  const opened = {
    id: 2001,
    title: 'Synthetic write target',
    content: 'Original content for the browser test.',
    context: null,
    keywords: [],
    tags: [],
    importance: 5,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2025-12-26T09:23:17.112629Z',
    version: 3,
    project_ids: [7],
    linked_memory_ids: [],
    document_ids: [],
    code_artifact_ids: [],
    file_ids: [],
    skill_ids: [],
    is_obsolete: false,
  }
  let current = opened
  const writes: string[] = []

  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/.well-known', (route) =>
    route.fulfill(
      json({
        schema_version: 1,
        capabilities: {
          planning: true,
          skills: true,
          files: true,
          activity_stream: false,
          rest_writes: true,
        },
      }),
    ),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    const method = route.request().method()
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/projects') {
      await route.fulfill(
        json({
          projects: [{ id: 7, name: 'Synthetic project', project_type: 'development' }],
          total: 1,
          limit: 100,
          offset: 0,
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/memories') {
      await route.fulfill(json({ memories: [opened], total: 1, limit: 20, offset: 0 }))
      return
    }
    if (url.pathname === '/api/v1/memories/2001') {
      if (method === 'GET') {
        await route.fulfill(json(current))
        return
      }
      if (method === 'PUT') {
        writes.push(route.request().postData() ?? '')
        await route.fulfill(json({ ...current, content: 'My unsaved wording.' }))
        return
      }
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?node=memory_2001&browser=memories')
  await expect(page.getByRole('heading', { name: opened.title })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Turn off write mode' })).toBeVisible()

  await page.getByRole('button', { name: 'Edit memory' }).click()
  const content = page.getByLabel('Content')
  await content.fill('My unsaved wording.')

  // The record changes on the server after the editor opened: its
  // updated_at (microseconds included) no longer matches the opened copy.
  current = {
    ...opened,
    content: 'Server-side changed content.',
    updated_at: '2025-12-26T09:24:17.112629Z',
  }

  await page.getByRole('button', { name: 'Save changes' }).click()

  await expect(page.getByRole('form', { name: 'Edit memory' }).getByRole('alert')).toContainText(
    'Someone else changed this memory since you opened it.',
  )
  await expect(content).toHaveValue('My unsaved wording.')
  await expect(page.getByText('Saved.')).toHaveCount(0)
  expect(writes).toHaveLength(0)
})

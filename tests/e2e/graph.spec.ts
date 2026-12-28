import { expect, type Page, test } from '@playwright/test'

const json = (body: unknown, status = 200) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(body),
})

type CopperCentroid = {
  width: number
  height: number
  x: number
  y: number
}

async function clickStrip(page: Page, name: string) {
  const button = page.getByRole('button', { name })
  if (await button.isVisible().catch(() => false)) {
    await button.click()
    return
  }
  const more = page.getByRole('button', { name: 'More actions' })
  if (await more.isVisible().catch(() => false)) {
    const menu = page.getByRole('menu')
    if (!(await menu.isVisible().catch(() => false))) await more.click()
  }
  await page.getByRole('button', { name }).click()
}

async function expectStripReadout(page: Page, pattern: RegExp, options?: { timeout?: number }) {
  // Totals live in the In this view panel now (beside Node types and
  // Connection groups), not on the bar or in its menu.
  const text = page.getByText(pattern)
  if (await text.isVisible().catch(() => false)) {
    await expect(text).toBeVisible(options)
    return
  }
  const region = page.getByRole('region', { name: 'In this view' })
  if (!(await region.isVisible().catch(() => false))) {
    await page.getByRole('button', { name: 'Toggle in this view panel' }).click()
  }
  await expect(text).toBeVisible(options)
}

async function findCopperCentroid(page: Page): Promise<CopperCentroid | null> {
  return page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas context missing')
    const { width, height } = canvas
    const pixels = context.getImageData(0, 0, width, height).data
    let count = 0
    let sumX = 0
    let sumY = 0
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * 4
        const red = pixels[index] ?? 0
        const green = pixels[index + 1] ?? 0
        const blue = pixels[index + 2] ?? 0
        if (
          (red >= 200 &&
            red <= 230 &&
            green >= 150 &&
            green <= 178 &&
            blue >= 110 &&
            blue <= 138) ||
          (red >= 150 && red <= 172 && green >= 112 && green <= 134 && blue >= 82 && blue <= 104)
        ) {
          count += 1
          sumX += x
          sumY += y
        }
      }
    }
    return count > 0 ? { width, height, x: sumX / count, y: sumY / count } : null
  })
}

async function findMemoryCentroid(page: Page): Promise<CopperCentroid | null> {
  return page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas context missing')
    const { width, height } = canvas
    const pixels = context.getImageData(0, 0, width, height).data
    let count = 0
    let sumX = 0
    let sumY = 0
    for (let offset = 0; offset < pixels.length; offset += 4) {
      const red = pixels[offset] ?? 0
      const green = pixels[offset + 1] ?? 0
      const blue = pixels[offset + 2] ?? 0
      if (
        (Math.abs(red - 94) < 3 && Math.abs(green - 234) < 3 && Math.abs(blue - 212) < 3) ||
        (Math.abs(red - 56) < 3 && Math.abs(green - 140) < 3 && Math.abs(blue - 127) < 3)
      ) {
        count += 1
        const pixel = offset / 4
        sumX += pixel % width
        sumY += Math.floor(pixel / width)
      }
    }
    return count > 0 ? { width, height, x: sumX / count, y: sumY / count } : null
  })
}

async function findStableMemoryCentroid(page: Page): Promise<CopperCentroid> {
  let previous: CopperCentroid | null = null
  let stable: CopperCentroid | null = null
  let stableSamples = 0
  await expect
    .poll(
      async () => {
        const current = await findMemoryCentroid(page)
        const unchanged =
          current &&
          previous &&
          current.width === previous.width &&
          current.height === previous.height &&
          Math.abs(current.x - previous.x) <= 0.5 &&
          Math.abs(current.y - previous.y) <= 0.5
        stableSamples = unchanged ? stableSamples + 1 : 0
        stable = stableSamples >= 8 ? current : null
        previous = current
        return stable !== null
      },
      { timeout: 25_000, intervals: [250] },
    )
    .toBe(true)
  if (!stable) throw new Error('Canvas memory node did not stabilise')
  return stable
}

async function maxGreenNear(page: Page, x: number, y: number): Promise<number> {
  return page.locator('canvas').evaluate(
    (canvas: HTMLCanvasElement, point) => {
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas context missing')
      const { width, height } = canvas
      const pixels = context.getImageData(0, 0, width, height).data
      let count = 0
      for (let dx = -6; dx <= 6; dx += 1) {
        for (let dy = -6; dy <= 6; dy += 1) {
          const px = Math.round(point.x + dx)
          const py = Math.round(point.y + dy)
          if (px < 0 || py < 0 || px >= width || py >= height) continue
          const i = (py * width + px) * 4
          const r = pixels[i] ?? 0
          const g = pixels[i + 1] ?? 0
          const b = pixels[i + 2] ?? 0
          // Highlighted ring in either theme: dark #9ce7dc, light #0a5c55.
          if (
            (Math.abs(r - 156) < 30 && Math.abs(g - 231) < 30 && Math.abs(b - 220) < 30) ||
            (Math.abs(r - 10) < 30 && Math.abs(g - 92) < 30 && Math.abs(b - 85) < 30)
          ) {
            count += 1
          }
        }
      }
      return count
    },
    { x, y },
  )
}

async function lineWarmPixels(
  page: Page,
  first: CopperCentroid,
  second: CopperCentroid,
): Promise<number> {
  return page.locator('canvas').evaluate(
    (canvas: HTMLCanvasElement, endpoints) => {
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas context missing')
      const { width, height } = canvas
      const pixels = context.getImageData(0, 0, width, height).data
      const seen = new Set<number>()
      for (let step = 0; step <= 100; step += 1) {
        const t = 0.3 + step * 0.004
        const x = Math.round(endpoints.first.x * (1 - t) + endpoints.second.x * t)
        const y = Math.round(endpoints.first.y * (1 - t) + endpoints.second.y * t)
        for (let dx = -2; dx <= 2; dx += 1) {
          for (let dy = -2; dy <= 2; dy += 1) {
            if (x + dx < 0 || y + dy < 0 || x + dx >= width || y + dy >= height) continue
            seen.add(((y + dy) * width + x + dx) * 4)
          }
        }
      }
      let warm = 0
      for (const offset of seen) {
        const red = pixels[offset] ?? 0
        const green = pixels[offset + 1] ?? 0
        const blue = pixels[offset + 2] ?? 0
        if (red > 140 && red > green && red > blue * 1.12) warm += 1
      }
      return warm
    },
    { first, second },
  )
}

async function findProjectCentroid(page: Page): Promise<CopperCentroid | null> {
  return page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas context missing')
    const { width, height } = canvas
    const pixels = context.getImageData(0, 0, width, height).data
    let count = 0
    let sumX = 0
    let sumY = 0
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * 4
        const red = pixels[index] ?? 0
        const green = pixels[index + 1] ?? 0
        const blue = pixels[index + 2] ?? 0
        if (
          (red >= 100 && red <= 150 && green >= 145 && green <= 195 && blue >= 190) ||
          (red >= 90 && red <= 110 && green >= 126 && green <= 142 && blue >= 165 && blue <= 181)
        ) {
          count += 1
          sumX += x
          sumY += y
        }
      }
    }
    return count > 0 ? { width, height, x: sumX / count, y: sumY / count } : null
  })
}

async function findStableProjectCentroid(page: Page): Promise<CopperCentroid> {
  let previous: CopperCentroid | null = null
  let stable: CopperCentroid | null = null
  let stableSamples = 0
  await expect
    .poll(
      async () => {
        const current = await findProjectCentroid(page)
        const unchanged =
          current &&
          previous &&
          current.width === previous.width &&
          current.height === previous.height &&
          Math.abs(current.x - previous.x) <= 0.5 &&
          Math.abs(current.y - previous.y) <= 0.5
        stableSamples = unchanged ? stableSamples + 1 : 0
        stable = stableSamples >= 8 ? current : null
        previous = current
        return stable !== null
      },
      { timeout: 25_000, intervals: [250] },
    )
    .toBe(true)
  if (!stable) throw new Error('Canvas project node did not stabilise')
  return stable
}

async function findStableCopperCentroid(page: Page): Promise<CopperCentroid> {
  let previous: CopperCentroid | null = null
  let stable: CopperCentroid | null = null
  let stableSamples = 0
  await expect
    .poll(
      async () => {
        const current = await findCopperCentroid(page)
        const unchanged =
          current &&
          previous &&
          current.width === previous.width &&
          current.height === previous.height &&
          Math.abs(current.x - previous.x) <= 0.5 &&
          Math.abs(current.y - previous.y) <= 0.5
        stableSamples = unchanged ? stableSamples + 1 : 0
        stable = stableSamples >= 4 ? current : null
        previous = current
        return stable !== null
      },
      { timeout: 25_000, intervals: [250] },
    )
    .toBe(true)
  if (!stable) throw new Error('Canvas entity node did not stabilise')
  return stable
}

async function measureInkBox(page: Page): Promise<{
  width: number
  height: number
  minX: number
  minY: number
  maxX: number
  maxY: number
  canvasWidth: number
  canvasHeight: number
}> {
  return page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas context missing')
    const { width, height } = canvas
    const pixels = context.getImageData(0, 0, width, height).data
    let minX = width
    let minY = height
    let maxX = -1
    let maxY = -1
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const index = (y * width + x) * 4
        const red = pixels[index] ?? 0
        const green = pixels[index + 1] ?? 0
        const blue = pixels[index + 2] ?? 0
        if (green > 125 && blue > 120 && green > red + 30) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }
    return {
      width: maxX < 0 ? 0 : maxX - minX + 1,
      height: maxY < 0 ? 0 : maxY - minY + 1,
      minX,
      minY,
      maxX,
      maxY,
      canvasWidth: width,
      canvasHeight: height,
    }
  })
}

async function measureInkBounds(page: Page): Promise<{ width: number; height: number }> {
  return page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas context missing')
    const { width, height } = canvas
    const pixels = context.getImageData(0, 0, width, height).data
    let minX = width
    let minY = height
    let maxX = -1
    let maxY = -1
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const index = (y * width + x) * 4
        const red = pixels[index] ?? 0
        const green = pixels[index + 1] ?? 0
        const blue = pixels[index + 2] ?? 0
        if (green > 125 && blue > 120 && green > red + 30) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }
    return maxX < 0 ? { width: 0, height: 0 } : { width: maxX - minX + 1, height: maxY - minY + 1 }
  })
}

const memory = {
  id: 101,
  title: 'Synthetic graph memory',
  content: 'Synthetic content used by the browser workflow test.',
  context: null,
  keywords: ['synthetic'],
  tags: ['fixture'],
  importance: 7,
  created_at: '2026-01-02T10:00:00Z',
  updated_at: '2026-01-03T11:00:00Z',
  project_ids: [7],
  linked_memory_ids: [102],
  source_repo: null,
  source_files: [],
  source_url: null,
  confidence: null,
  encoding_agent: null,
  encoding_version: null,
  is_obsolete: false,
  access_count: 0,
  last_accessed_at: null,
}

const subgraph = {
  nodes: [
    {
      id: 'memory_101',
      type: 'memory',
      label: 'Synthetic graph memory',
      depth: 0,
      data: { importance: 7, tags: ['fixture'] },
    },
    {
      id: 'memory_102',
      type: 'memory',
      label: 'Synthetic neighbour memory',
      depth: 1,
      data: { importance: 4, tags: [] },
    },
    {
      id: 'project_7',
      type: 'project',
      label: 'Synthetic project',
      depth: 1,
      data: { name: 'Synthetic project', status: 'active' },
    },
    {
      id: 'entity_9',
      type: 'entity',
      label: 'Synthetic entity',
      depth: 1,
      data: { name: 'Synthetic entity', entity_type: 'System' },
    },
  ],
  edges: [
    {
      id: 'memory_101_memory_102',
      source: 'memory_101',
      target: 'memory_102',
      type: 'memory_link',
      data: null,
    },
    {
      id: 'memory_101_entity_9',
      source: 'memory_101',
      target: 'entity_9',
      type: 'entity_memory',
      data: null,
    },
    {
      id: 'dangling-edge',
      source: 'memory_101',
      target: 'memory_999',
      type: 'memory_link',
      data: null,
    },
  ],
  meta: {
    center_node_id: 'memory_101',
    depth: 1,
    node_types: ['memory', 'project'],
    max_nodes: 100,
    memory_count: 2,
    entity_count: 0,
    project_count: 1,
    document_count: 0,
    code_artifact_count: 0,
    file_count: 0,
    edge_count: 1,
    memory_link_count: 1,
    entity_relationship_count: 0,
    entity_memory_count: 0,
    entity_project_count: 0,
    memory_project_count: 0,
    document_project_count: 0,
    code_artifact_project_count: 0,
    memory_document_count: 0,
    memory_code_artifact_count: 0,
    memory_file_count: 0,
    file_project_count: 0,
    entity_file_count: 0,
    skill_count: 0,
    memory_skill_count: 0,
    skill_project_count: 0,
    skill_file_count: 0,
    skill_code_artifact_count: 0,
    skill_document_count: 0,
    plan_count: 0,
    task_count: 0,
    plan_project_count: 0,
    plan_task_count: 0,
    truncated: false,
  },
}

test.beforeEach(async ({ page }) => {
  await page.route('**/.well-known', (route) =>
    route.fulfill(
      json({
        schema_version: 1,
        capabilities: { planning: true, skills: true, files: true, activity_stream: false },
      }),
    ),
  )
})

test('bare graph loads a paginated memory and project overview', async ({ page }) => {
  const requests: URL[] = []
  const project = {
    id: 'project_7',
    type: 'project',
    label: 'Synthetic overview project',
    data: { id: 7, name: 'Synthetic overview project', status: 'active' },
  }
  const memoryNode = (id: number, title: string) => ({
    id: `memory_${id}`,
    type: 'memory',
    label: title,
    data: { id, title, importance: 5, tags: [] },
  })
  const pages = [
    {
      nodes: [
        memoryNode(1, 'Synthetic overview memory one'),
        memoryNode(2, 'Synthetic overview memory two'),
        project,
      ],
      edges: [
        {
          id: 'memory_1_memory_2',
          source: 'memory_1',
          target: 'memory_2',
          type: 'memory_link',
        },
        {
          id: 'memory_1_project_7',
          source: 'memory_1',
          target: 'project_7',
          type: 'memory_project',
        },
        {
          id: 'dangling-overview-edge',
          source: 'memory_1',
          target: 'memory_999',
          type: 'memory_link',
        },
      ],
      meta: {
        memory_count: 2,
        total_memory_count: 3,
        offset: 0,
        limit: 2,
        has_more: true,
        project_count: 1,
        entity_count: 0,
        document_count: 0,
        code_artifact_count: 0,
        file_count: 0,
        skill_count: 0,
        plan_count: 0,
        task_count: 0,
        edge_count: 2,
      },
    },
    {
      nodes: [memoryNode(3, 'Synthetic overview memory three'), project],
      edges: [
        {
          id: 'memory_3_project_7',
          source: 'memory_3',
          target: 'project_7',
          type: 'memory_project',
        },
        {
          id: 'memory_1_project_7',
          source: 'memory_1',
          target: 'project_7',
          type: 'memory_project',
        },
      ],
      meta: {
        memory_count: 1,
        total_memory_count: 3,
        offset: 2,
        limit: 2,
        has_more: false,
        project_count: 1,
        entity_count: 0,
        document_count: 0,
        code_artifact_count: 0,
        file_count: 0,
        skill_count: 0,
        plan_count: 0,
        task_count: 0,
        edge_count: 1,
      },
    },
  ]

  let releasePageTwo: (() => void) | undefined
  const pageTwoGate = new Promise<void>((resolve) => {
    releasePageTwo = resolve
  })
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
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      const offset = Number(url.searchParams.get('offset') ?? 0)
      if (offset === 2) await pageTwoGate
      const pageData = pages.find((candidate) => candidate.meta.offset === offset)
      await route.fulfill(json(pageData ?? { error: 'unexpected offset' }))
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph')
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  // Bounded first load: the first page lands sampled, the rest is
  // deliberate (Load more) rather than a silent walk.
  await expect(page.getByRole('button', { name: /Synthetic overview project/ })).toBeVisible()
  releasePageTwo?.()
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect(
    page.getByText(
      'Some connections between memories may be missing until Forgetful #221 is fixed.',
    ),
  ).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Synthetic overview project/ })).toBeVisible()
  await expect(page.getByLabel('Include Entity')).not.toBeChecked()
  await expect(page.getByLabel('Include File')).not.toBeChecked()
  await expect(page.getByLabel('Memory', { exact: true }).locator('..')).toContainText('· 3')
  await expect(page.getByLabel('Project', { exact: true }).locator('..')).toContainText('· 1')
  await expectStripReadout(page, /3 edges/)
  await expectStripReadout(page, /4 nodes/)

  const overviewRequests = requests.filter((url) => url.pathname === '/api/v1/graph')
  // Compact probe first (offset 0), then the paginated walk on this stub.
  expect(overviewRequests.map((url) => url.searchParams.get('offset'))).toEqual(['0', '0', '2'])
  for (const url of overviewRequests) {
    expect(url.searchParams.get('node_types')).toBe(
      'memory,project,entity,document,code_artifact,file,skill,plan,task',
    )
    if (url.searchParams.get('projection') !== 'compact') {
      expect(url.searchParams.get('limit')).toBe('100')
    }
    expect(url.searchParams.get('sort_by')).toBe('created_at')
    expect(url.searchParams.get('sort_order')).toBe('asc')
  }
  // The dock's browse list loads the memories collection on purpose; the
  // overview itself must not request node detail or a focused subgraph.
  expect(requests.some((url) => url.pathname.startsWith('/api/v1/memories/'))).toBe(false)
  expect(requests.some((url) => url.pathname === '/api/v1/graph/subgraph')).toBe(false)
})

test('optional graph types load only when selected', async ({ page }) => {
  const requests: URL[] = []
  const nodes = [
    { id: 'memory_1', type: 'memory', label: 'Synthetic optional memory', data: { id: 1 } },
    { id: 'project_7', type: 'project', label: 'Synthetic optional project', data: { id: 7 } },
    { id: 'entity_9', type: 'entity', label: 'Synthetic optional entity', data: { id: 9 } },
    { id: 'document_3', type: 'document', label: 'Synthetic optional document', data: { id: 3 } },
    { id: 'code_artifact_4', type: 'code_artifact', label: 'Synthetic code', data: { id: 4 } },
    { id: 'file_5', type: 'file', label: 'synthetic-file.txt', data: { id: 5 } },
    { id: 'skill_6', type: 'skill', label: 'synthetic-skill', data: { id: 6 } },
    { id: 'plan_8', type: 'plan', label: 'Synthetic plan', data: { id: 8 } },
    { id: 'task_10', type: 'task', label: 'Synthetic task', data: { id: 10 } },
  ]
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes,
          edges: [],
          meta: {
            memory_count: 1,
            total_memory_count: 1,
            offset: 0,
            limit: 100,
            has_more: false,
            entity_count: 1,
            project_count: 1,
            document_count: 1,
            code_artifact_count: 1,
            file_count: 1,
            skill_count: 1,
            plan_count: 1,
            task_count: 1,
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto(
    '/#/graph?types=memory,project,entity,document,code_artifact,file,skill,plan,task',
  )
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  for (const type of ['Entity', 'Document', 'Code artifact', 'File', 'Skill', 'Plan', 'Task']) {
    await expect(page.getByLabel(`Include ${type}`)).toBeChecked()
  }
  expect(requests.filter((url) => url.pathname === '/api/v1/graph')).toHaveLength(2) // compact probe + paginated page
  expect(
    requests.find((url) => url.pathname === '/api/v1/graph')?.searchParams.get('node_types'),
  ).toBe('memory,project,entity,document,code_artifact,file,skill,plan,task')
  expect(requests.some((url) => url.pathname.startsWith('/api/v1/entities/'))).toBe(false)
  expect(requests.some((url) => url.pathname.startsWith('/api/v1/plans/'))).toBe(false)
})

test('entity cap warning survives project scoping with no matching entities', async ({ page }) => {
  const entities = Array.from({ length: 10_000 }, (_, index) => ({
    id: `entity_${1000 + index}`,
    type: 'entity',
    label: `Contract entity ${index}`,
    data: { id: 1000 + index, name: `Contract entity ${index}`, entity_type: 'System' },
  }))
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [
            { id: 'project_1', type: 'project', label: 'Foreign project', data: { id: 1 } },
            { id: 'project_2', type: 'project', label: 'Scoped project', data: { id: 2 } },
            ...entities,
          ],
          edges: [],
          meta: {
            memory_count: 0,
            total_memory_count: 0,
            offset: 0,
            limit: 100,
            has_more: false,
            entity_count: 10000,
            project_count: 2,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?project=2&types=entity')
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.getByText(/Entity results are capped by the API/)).toBeVisible()
  await expect(page.getByRole('button', { name: /Scoped project/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Contract entity 0/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Foreign project/ })).toHaveCount(0)
})

test('plan and entity colours are distinct on the canvas and node list', async ({ page }) => {
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [
            { id: 'memory_1', type: 'memory', label: 'Colour memory', data: { id: 1 } },
            { id: 'project_7', type: 'project', label: 'Colour project', data: { id: 7 } },
            { id: 'entity_9', type: 'entity', label: 'Colour entity', data: { id: 9 } },
            { id: 'plan_8', type: 'plan', label: 'Colour plan', data: { id: 8 } },
          ],
          edges: [],
          meta: {
            memory_count: 1,
            total_memory_count: 1,
            offset: 0,
            limit: 100,
            has_more: false,
            entity_count: 1,
            project_count: 1,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 1,
            task_count: 0,
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?types=memory,project,entity,plan')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('[data-graph-engine]')).toHaveAttribute(
    'data-graph-engine',
    'stopped',
    {
      timeout: 15_000,
    },
  )
  const readColours = () =>
    page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas context missing')
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
      const count = (red: number, green: number, blue: number): number => {
        let matches = 0
        for (let offset = 0; offset < pixels.length; offset += 4) {
          if (
            Math.abs((pixels[offset] ?? 0) - red) < 3 &&
            Math.abs((pixels[offset + 1] ?? 0) - green) < 3 &&
            Math.abs((pixels[offset + 2] ?? 0) - blue) < 3
          ) {
            matches += 1
          }
        }
        return matches
      }
      return {
        plan: count(186, 97, 199),
        entity: count(161, 123, 93),
      }
    })
  await expect.poll(async () => (await readColours()).plan).toBeGreaterThan(0)
  await expect.poll(async () => (await readColours()).entity).toBeGreaterThan(0)

  const planButton = page.getByRole('button', { name: /Colour plan/ })
  const entityButton = page.getByRole('button', { name: /Colour entity/ })
  await expect(planButton.locator('span').first()).toHaveCSS(
    'background-color',
    'rgb(186, 97, 199)',
  )
  await expect(entityButton.locator('span').first()).toHaveCSS(
    'background-color',
    'rgb(161, 123, 93)',
  )
})

test('focused graph uses the same plan and entity colours', async ({ page }) => {
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/memories/1') {
      await route.fulfill(json({ id: 1, title: 'Focused colour memory', content: 'Focused.' }))
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_1',
              type: 'memory',
              label: 'Focused colour memory',
              depth: 0,
              data: { importance: 5 },
            },
            {
              id: 'entity_9',
              type: 'entity',
              label: 'Focused colour entity',
              depth: 1,
              data: { name: 'Focused colour entity' },
            },
            {
              id: 'plan_8',
              type: 'plan',
              label: 'Focused colour plan',
              depth: 1,
              data: { title: 'Focused colour plan' },
            },
          ],
          edges: [],
          meta: {
            center_node_id: 'memory_1',
            depth: 1,
            node_types: ['memory', 'entity', 'plan'],
            max_nodes: 100,
            edge_count: 0,
            truncated: false,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?memory=1')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('[data-graph-engine]')).toHaveAttribute(
    'data-graph-engine',
    'stopped',
    {
      timeout: 15_000,
    },
  )
  const readColours = () =>
    page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas context missing')
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
      const count = (red: number, green: number, blue: number): number => {
        let matches = 0
        for (let offset = 0; offset < pixels.length; offset += 4) {
          if (
            Math.abs((pixels[offset] ?? 0) - red) < 3 &&
            Math.abs((pixels[offset + 1] ?? 0) - green) < 3 &&
            Math.abs((pixels[offset + 2] ?? 0) - blue) < 3
          ) {
            matches += 1
          }
        }
        return matches
      }
      return { plan: count(186, 97, 199), entity: count(161, 123, 93) }
    })
  await expect.poll(async () => (await readColours()).plan).toBeGreaterThan(0)
  await expect.poll(async () => (await readColours()).entity).toBeGreaterThan(0)
  await expect(
    page
      .getByRole('button', { name: /Focused colour plan/ })
      .locator('span')
      .first(),
  ).toHaveCSS('background-color', 'rgb(186, 97, 199)')
  await expect(
    page
      .getByRole('button', { name: /Focused colour entity/ })
      .locator('span')
      .first(),
  ).toHaveCSS('background-color', 'rgb(161, 123, 93)')
})

test('disabled graph capabilities exclude optional node types from requests', async ({ page }) => {
  const requests: URL[] = []
  await page.route('**/.well-known', (route) =>
    route.fulfill(
      json({
        schema_version: 1,
        capabilities: { planning: false, skills: false, files: false, activity_stream: false },
      }),
    ),
  )
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [
            { id: 'project_7', type: 'project', label: 'Synthetic project', data: { id: 7 } },
            { id: 'entity_9', type: 'entity', label: 'Synthetic entity', data: { id: 9 } },
          ],
          edges: [],
          meta: {
            memory_count: 0,
            total_memory_count: 0,
            offset: 0,
            limit: 100,
            has_more: false,
            entity_count: 1,
            project_count: 1,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto(
    '/#/graph?types=memory,project,entity,file,skill,plan,task,document,code_artifact',
  )
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  for (const label of ['File', 'Skill', 'Plan', 'Task']) {
    await expect(page.getByLabel(`Include ${label}`)).toBeDisabled()
    await expect(page.getByLabel(`Include ${label}`)).not.toBeChecked()
  }
  await expect(page.getByLabel('Include Entity')).toBeChecked()
  await expect(page.getByLabel('Include Document')).toBeChecked()
  await expect(page.getByLabel('Include Code artifact')).toBeChecked()
  await expect(page.getByText(/Some selected node types are unavailable/)).toBeVisible()
  const graphRequest = requests.find((url) => url.pathname === '/api/v1/graph')
  expect(graphRequest?.searchParams.get('node_types')).toBe(
    'memory,project,entity,document,code_artifact',
  )
})

test('unknown graph capability permits optional reads with a retry notice', async ({ page }) => {
  const requests: URL[] = []
  await page.route('**/.well-known', (route) =>
    route.fulfill(json({ error: 'Capability unavailable' }, 500)),
  )
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [
            { id: 'memory_1', type: 'memory', label: 'Synthetic memory', data: { id: 1 } },
            { id: 'project_7', type: 'project', label: 'Synthetic project', data: { id: 7 } },
            { id: 'file_5', type: 'file', label: 'synthetic.txt', data: { id: 5 } },
          ],
          edges: [],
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
            file_count: 1,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?types=memory,project,file')
  await expect(page.getByText(/status unknown/).first()).toBeVisible()
  await expect(page.getByLabel('Include File')).toBeChecked()
  await expect(page.getByRole('button', { name: 'Retry status' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  const graphRequest = requests.find((url) => url.pathname === '/api/v1/graph')
  expect(graphRequest?.searchParams.get('node_types')).toBe(
    'memory,project,entity,document,code_artifact,file,skill,plan,task',
  )
})

test('project overview filters memories at the API and scopes optional records', async ({
  page,
}) => {
  const requests: URL[] = []
  const nodes = [
    { id: 'memory_2', type: 'memory', label: 'Synthetic project two memory', data: { id: 2 } },
    { id: 'project_1', type: 'project', label: 'Synthetic project one', data: { id: 1 } },
    { id: 'project_2', type: 'project', label: 'Synthetic project two', data: { id: 2 } },
    { id: 'entity_1', type: 'entity', label: 'Entity project one', data: { id: 1 } },
    { id: 'entity_2', type: 'entity', label: 'Entity project two', data: { id: 2 } },
    {
      id: 'document_1',
      type: 'document',
      label: 'Document project one',
      data: { id: 1, title: 'Document project one', document_type: 'note', tags: [] },
    },
    {
      id: 'document_2',
      type: 'document',
      label: 'Document project two',
      data: { id: 2, title: 'Document project two', document_type: 'note', tags: [] },
    },
    {
      id: 'code_artifact_1',
      type: 'code_artifact',
      label: 'Code project one',
      data: { id: 1, title: 'Code project one', language: 'typescript', tags: [] },
    },
    {
      id: 'code_artifact_2',
      type: 'code_artifact',
      label: 'Code project two',
      data: { id: 2, title: 'Code project two', language: 'typescript', tags: [] },
    },
    { id: 'file_1', type: 'file', label: 'file-one.txt', data: { id: 1, project_id: 1 } },
    { id: 'file_2', type: 'file', label: 'file-two.txt', data: { id: 2, project_id: 2 } },
    { id: 'skill_1', type: 'skill', label: 'skill-one', data: { id: 1, project_id: 1 } },
    { id: 'skill_2', type: 'skill', label: 'skill-two', data: { id: 2, project_id: 2 } },
    { id: 'plan_1', type: 'plan', label: 'Plan project one', data: { id: 1, project_id: 1 } },
    { id: 'plan_2', type: 'plan', label: 'Plan project two', data: { id: 2, project_id: 2 } },
    { id: 'task_1', type: 'task', label: 'Task plan one', data: { id: 1, plan_id: 1 } },
    { id: 'task_2', type: 'task', label: 'Task plan two', data: { id: 2, plan_id: 2 } },
  ]
  const edges = [
    ['memory_2_project_2', 'memory_2', 'project_2', 'memory_project'],
    ['entity_1_project_1', 'entity_1', 'project_1', 'entity_project'],
    ['entity_2_project_2', 'entity_2', 'project_2', 'entity_project'],
    ['document_1_project_1', 'document_1', 'project_1', 'document_project'],
    ['document_2_project_2', 'document_2', 'project_2', 'document_project'],
    ['code_artifact_1_project_1', 'code_artifact_1', 'project_1', 'code_artifact_project'],
    ['code_artifact_2_project_2', 'code_artifact_2', 'project_2', 'code_artifact_project'],
    ['file_1_project_1', 'file_1', 'project_1', 'file_project'],
    ['file_2_project_2', 'file_2', 'project_2', 'file_project'],
    ['skill_1_project_1', 'skill_1', 'project_1', 'skill_project'],
    ['skill_2_project_2', 'skill_2', 'project_2', 'skill_project'],
    ['plan_1_project_1', 'plan_1', 'project_1', 'plan_project'],
    ['plan_2_project_2', 'plan_2', 'project_2', 'plan_project'],
    ['plan_1_task_1', 'plan_1', 'task_1', 'plan_task'],
    ['plan_2_task_2', 'plan_2', 'task_2', 'plan_task'],
  ].map(([id, source, target, type]) => ({ id, source, target, type }))

  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes,
          edges,
          meta: {
            memory_count: 1,
            total_memory_count: 1,
            offset: 0,
            limit: 100,
            has_more: false,
            entity_count: 2,
            project_count: 2,
            document_count: 2,
            code_artifact_count: 2,
            file_count: 2,
            skill_count: 2,
            plan_count: 2,
            task_count: 2,
            edge_count: edges.length,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto(
    '/#/graph?project=2&types=memory,project,entity,document,code_artifact,file,skill,plan,task',
  )
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect(page).toHaveURL(/project=2/)
  await expect(page.getByText(/The project filter applies to memories in the API/)).toBeVisible()
  for (const label of [
    'Synthetic project two memory',
    'Synthetic project two',
    'Entity project two',
    'Document project two',
    'Code project two',
    'file-two.txt',
    'skill-two',
    'Plan project two',
    'Task plan two',
  ]) {
    await expect(page.getByRole('button', { name: new RegExp(label) }).first()).toBeVisible()
  }
  for (const label of [
    'Synthetic project one',
    'Entity project one',
    'Document project one',
    'Code project one',
    'file-one.txt',
    'skill-one',
    'Plan project one',
    'Task plan one',
  ]) {
    await expect(page.getByRole('button', { name: new RegExp(label) })).toHaveCount(0)
  }
  await expectStripReadout(page, /9 nodes/)
  const graphRequest = requests.find((url) => url.pathname === '/api/v1/graph')
  expect(graphRequest?.searchParams.get('project_id')).toBe('2')
  expect(requests.some((url) => url.pathname === '/api/v1/projects')).toBe(false)
  expect(requests.some((url) => /^\/api\/v1\/plans\/\d+$/.test(url.pathname))).toBe(false)
})

test('project overview keeps the requested project when it has no memories', async ({ page }) => {
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [
            { id: 'project_1', type: 'project', label: 'Project with memory', data: { id: 1 } },
            { id: 'project_2', type: 'project', label: 'Empty project', data: { id: 2 } },
          ],
          edges: [],
          meta: {
            memory_count: 0,
            total_memory_count: 0,
            offset: 0,
            limit: 100,
            has_more: false,
            entity_count: 0,
            project_count: 2,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?project=2')
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: /Empty project/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Project with memory/ })).toHaveCount(0)
  await expectStripReadout(page, /1 nodes/)
  await expectStripReadout(page, /0 edges?/)
})

test('graph overview reports a later-page failure and retries from the start', async ({ page }) => {
  let pageTwoAttempts = 0
  const requests: URL[] = []
  const meta = (offset: number, memoryCount: number, hasMore: boolean) => ({
    memory_count: memoryCount,
    total_memory_count: 3,
    offset,
    limit: 2,
    has_more: hasMore,
    entity_count: 0,
    project_count: 1,
    document_count: 0,
    code_artifact_count: 0,
    file_count: 0,
    skill_count: 0,
    plan_count: 0,
    task_count: 0,
    edge_count: 0,
  })
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      const offset = Number(url.searchParams.get('offset') ?? 0)
      if (offset === 0) {
        await route.fulfill(
          json({
            nodes: [
              { id: 'memory_1', type: 'memory', label: 'Page one memory', data: { id: 1 } },
              { id: 'memory_2', type: 'memory', label: 'Page two memory', data: { id: 2 } },
              { id: 'project_7', type: 'project', label: 'Project', data: { id: 7 } },
            ],
            edges: [],
            meta: meta(0, 2, true),
          }),
        )
        return
      }
      pageTwoAttempts += 1
      if (pageTwoAttempts === 1) {
        await route.fulfill(json({ error: 'Synthetic page two failure' }, 500))
        return
      }
      await route.fulfill(
        json({
          nodes: [
            { id: 'memory_3', type: 'memory', label: 'Page three memory', data: { id: 3 } },
            { id: 'project_7', type: 'project', label: 'Project', data: { id: 7 } },
          ],
          edges: [],
          meta: meta(2, 1, false),
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph')
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('Could not finish loading overview')
  await expect(alert).toContainText('Loaded 2 of 3 memories before the failure')
  await expect(page.locator('canvas')).toHaveCount(0)
  await expect(page.getByText(/3 nodes/)).toHaveCount(0)

  const retryRequest = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/graph' && url.searchParams.get('offset') === '0'
  })
  await alert.getByRole('button', { name: 'Retry' }).click()
  await retryRequest
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expectStripReadout(page, /4 nodes/)
  expect(requests.filter((url) => url.pathname === '/api/v1/graph')).toHaveLength(5) // compact probe + 4 paginated
})

// Shared 450-memory paged fixture for the loading-camera tests:
// pages land slowly enough to interact mid-load, and the counter
// lets a test reset between modes on the same page.
async function registerPaged450(
  page: Page,
  counter: { requests: number },
  options: { delayMs: number; gate?: () => Promise<void> },
) {
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/.well-known') {
      await route.fulfill(
        json({
          schema_version: 1,
          capabilities: { planning: true, skills: true, files: true, activity_stream: false },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/graph') {
      counter.requests += 1
      await new Promise((resolve) => setTimeout(resolve, options.delayMs))
      const offset = Number(url.searchParams.get('offset') ?? 0)
      if (options.gate && offset >= 200) await options.gate()
      const limit = Number(url.searchParams.get('limit') ?? 100)
      const slice = Array.from({ length: Math.max(0, Math.min(limit, 450 - offset)) }, (_, i) => ({
        id: `memory_${2000 + offset + i}`,
        type: 'memory',
        label: `Seq memory ${offset + i}`,
        data: { id: 2000 + offset + i, importance: 5 },
      }))
      await route.fulfill(
        json({
          nodes: slice,
          edges: [],
          meta: {
            memory_count: slice.length,
            total_memory_count: 450,
            offset,
            limit: slice.length,
            has_more: offset + limit < 450,
            entity_count: 0,
            project_count: 0,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })
}

type SettledCamera = { k: number; tx: number; ty: number; width: number; height: number }

async function settledCamera(page: Page): Promise<SettledCamera> {
  const graphContainer = page.locator('[data-graph-engine]')
  let settled = ''
  let streak = 0
  let lastSeen = ''
  // Three consecutive equal reads spanning ~600ms: two reads can
  // coincide on a starved-frame plateau mid-tween under load.
  await expect
    .poll(
      async () => {
        await page.waitForTimeout(200)
        const current = await graphContainer.getAttribute('data-graph-camera')
        if (current !== null && current === lastSeen && current !== '1:0:0') {
          streak += 1
          settled = current
        } else {
          streak = 0
          settled = ''
        }
        lastSeen = current ?? ''
        return streak
      },
      { timeout: 20_000 },
    )
    .toBeGreaterThanOrEqual(3)
  const [k = 0, tx = 0, ty = 0] = settled.split(':').map(Number)
  const { width, height } = await page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => ({
    width: canvas.clientWidth,
    height: canvas.clientHeight,
  }))
  return { k, tx, ty, width, height }
}

// The settled fit fires at engine stop after loading completes:
// wait for that stop plus its glide before reading a final camera,
// so a stability poll cannot return the pre-fit camera from the
// quiet settle window.
async function awaitEngineStopped(page: Page) {
  await expect
    .poll(async () => page.locator('[data-graph-engine]').getAttribute('data-graph-engine'), {
      timeout: 20_000,
    })
    .toBe('stopped')
  await page.waitForTimeout(700)
}

async function attemptWheelZoom(page: Page) {
  const canvasBox = await page.locator('canvas').boundingBox()
  if (!canvasBox) throw new Error('Canvas has no box')
  await page.mouse.move(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2)
  await page.mouse.wheel(0, -600)
}

async function attemptCameraInput(page: Page) {
  const canvasBox = await page.locator('canvas').boundingBox()
  if (!canvasBox) throw new Error('Canvas has no box')
  // Start in the fitted padding corner, where no node can sit:
  // a centre drag could land on a node, and click-selection pans
  // the camera by design, which would mask the lock being tested.
  const cx = canvasBox.x + 24
  const cy = canvasBox.y + 24
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 60, cy + 40, { steps: 4 })
  await page.mouse.up()
  await page.mouse.wheel(0, -600)
}

test('sequential loading locks the camera until the load completes', async ({ page }) => {
  const counter = { requests: 0 }
  let releaseGate: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    releaseGate = resolve
  })
  await registerPaged450(page, counter, {
    delayMs: 400,
    gate: () => gate,
  })
  // Wide viewport so the inline top-bar row (not the More menu) is
  // showing while the load runs.
  await page.setViewportSize({ width: 2100, height: 1000 })
  await page.goto('/#/graph?load=sequential')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  // Two pages landed; the third request is held at the gate, so no
  // further batch can arrive while camera input is attempted.
  await expect.poll(() => counter.requests, { timeout: 15_000 }).toBe(3)
  // Page two is committed and painted (not just requested) before
  // the baseline camera is read: page three waits at the gate.
  await expect(page.getByRole('img', { name: /with 200 nodes/ })).toBeVisible({ timeout: 15_000 })
  const before = await settledCamera(page)
  expect(before.k).toBeGreaterThan(0)
  // Wheel twice, re-stabilising between attempts: an automatic
  // widen triggered by page two's commit can land during the first
  // attempt window under load, so the lock invariant is that the
  // second attempt leaves the stabilised camera exact. Wheel is
  // used for the equality proof because it cannot land a click on
  // a node (selection pans by design); a drag attempt follows for
  // the no-notice and final-fit assertions below.
  await attemptWheelZoom(page)
  await page.waitForTimeout(300)
  const afterFirst = await settledCamera(page)
  await attemptWheelZoom(page)
  await page.waitForTimeout(300)
  const afterSecond = await settledCamera(page)
  await attemptCameraInput(page)
  expect({ k: afterSecond.k, tx: afterSecond.tx, ty: afterSecond.ty }).toEqual({
    k: afterFirst.k,
    tx: afterFirst.tx,
    ty: afterFirst.ty,
  })
  await expect(page.getByText('Automatic reframing paused — you took the camera')).toHaveCount(0)
  // Load-mode switching is disabled while the load is in progress,
  // and the cross-page and obsolete controls lock with it.
  await expect(page.getByLabel('Load mode')).toBeDisabled()
  await expect(page.getByRole('checkbox', { name: 'Cross-page links' })).toBeDisabled()
  await expect(page.getByLabel('Graph obsolete filter')).toBeDisabled()

  releaseGate()
  await expect.poll(() => counter.requests, { timeout: 15_000 }).toBe(5)
  await awaitEngineStopped(page)
  // The attempted input did not pause or cancel automatic framing:
  // the finished load fits the whole corpus, tighter than the
  // two-page early framing.
  const final = await settledCamera(page)
  expect(final.k).toBeLessThan(before.k * 0.92)
  // Once the load has landed, switching mode is available again and
  // the new mode load runs cleanly to completion.
  await expect(page.getByLabel('Load mode')).toBeEnabled()
  counter.requests = 0
  await page.getByLabel('Load mode').selectOption('parallel')
  await expect.poll(() => counter.requests, { timeout: 15_000 }).toBe(5)
  await expect(page.getByLabel('Load mode')).toHaveValue('parallel')
  await expect(page.getByRole('img', { name: /with 450 nodes/ })).toBeVisible({ timeout: 15_000 })
})

test('parallel loading locks the camera, shows no paused notice, and finishes fitted', async ({
  page,
}) => {
  const counter = { requests: 0 }
  await registerPaged450(page, counter, { delayMs: 300 })

  await page.goto('/#/graph?load=parallel&batch=2')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => counter.requests, { timeout: 15_000 }).toBeGreaterThanOrEqual(2)
  await page.waitForTimeout(700)
  const earlyRaw = await page.locator('[data-graph-engine]').getAttribute('data-graph-camera')
  const earlyZoom = Number(earlyRaw?.split(':')[0] ?? '0')
  expect(earlyZoom).toBeGreaterThan(0)
  await attemptCameraInput(page)
  await expect(page.getByText('Automatic reframing paused — you took the camera')).toHaveCount(0)
  await expect.poll(() => counter.requests, { timeout: 15_000 }).toBe(5)
  await awaitEngineStopped(page)
  const final = await settledCamera(page)
  // One settled fit at completion frames the whole corpus tighter
  // than the partial early framing, centred rather than resting
  // toward the bottom of the screen.
  expect(final.k).toBeLessThan(earlyZoom * 0.92)
  const ink = await measureInkBox(page)
  const inkCentreY = (ink.minY + ink.maxY) / 2 / ink.canvasHeight
  expect(inkCentreY).toBeGreaterThan(0.3)
  expect(inkCentreY).toBeLessThan(0.7)
})

test('sequential and parallel loads finish with consistent framing', async ({ page }) => {
  const counter = { requests: 0 }
  await registerPaged450(page, counter, { delayMs: 250 })

  await page.goto('/#/graph?load=sequential')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => counter.requests, { timeout: 15_000 }).toBe(5)
  await awaitEngineStopped(page)
  const sequentialFinal = await settledCamera(page)
  const sequentialInk = await measureInkBox(page)
  const sequentialCentreY =
    (sequentialInk.minY + sequentialInk.maxY) / 2 / sequentialInk.canvasHeight

  counter.requests = 0
  await page.goto('about:blank')
  await page.goto('/#/graph?load=parallel&batch=2')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => counter.requests, { timeout: 15_000 }).toBe(5)
  await awaitEngineStopped(page)
  const parallelFinal = await settledCamera(page)
  const parallelInk = await measureInkBox(page)
  const parallelCentreY = (parallelInk.minY + parallelInk.maxY) / 2 / parallelInk.canvasHeight

  // Same corpus, same settled fit: the fitted ink fills a similar
  // fraction of the canvas in both modes and neither rests toward
  // the bottom (the drawn graph's ink centre sits near the middle
  // in both). Ink fraction is layout-scale independent; raw zoom
  // is not, since this fixture's spread varies with arrival timing.
  expect(sequentialFinal.k).toBeGreaterThan(0)
  expect(parallelFinal.k).toBeGreaterThan(0)
  const sequentialWidthFraction = sequentialInk.width / sequentialInk.canvasWidth
  const parallelWidthFraction = parallelInk.width / parallelInk.canvasWidth
  const widthRatio = sequentialWidthFraction / parallelWidthFraction
  expect(widthRatio).toBeGreaterThan(0.5)
  expect(widthRatio).toBeLessThan(2.0)
  for (const centreY of [sequentialCentreY, parallelCentreY]) {
    expect(centreY).toBeGreaterThan(0.3)
    expect(centreY).toBeLessThan(0.7)
  }
  expect(Math.abs(sequentialCentreY - parallelCentreY)).toBeLessThan(0.2)
})

test('no camera wiggle after requests finish while the graph settles', async ({ page }) => {
  const counter = { requests: 0 }
  await registerPaged450(page, counter, { delayMs: 250 })
  await page.goto('/#/graph?load=sequential')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => counter.requests, { timeout: 15_000 }).toBe(5)
  // Requests are done: wait until the camera is first stable
  // (last publish and widen tween landed), then sample. From here
  // the camera must not wiggle while nodes attach and settle. One
  // smooth glide to the settled fit is the only permitted move: a
  // single movement episode with at most one reversal per axis.
  await settledCamera(page)
  const container = page.locator('[data-graph-engine]')
  const samples: Array<{ k: number; tx: number; ty: number }> = []
  for (let i = 0; i < 40; i += 1) {
    const raw = await container.getAttribute('data-graph-camera')
    const [k = 0, tx = 0, ty = 0] = (raw ?? '').split(':').map(Number)
    samples.push({ k, tx, ty })
    await page.waitForTimeout(150)
  }
  const reversalsFor = (values: number[]): number => {
    const steps = values
      .flatMap((value, index) => (index === 0 ? [] : [value - (values[index - 1] ?? 0)]))
      .filter((step) => Math.abs(step) >= 1.5)
    let reversals = 0
    for (let i = 1; i < steps.length; i += 1) {
      if (Math.sign(steps[i] ?? 0) !== Math.sign(steps[i - 1] ?? 0)) reversals += 1
    }
    return reversals
  }
  const txReversals = reversalsFor(samples.map((sample) => sample.tx))
  const tyReversals = reversalsFor(samples.map((sample) => sample.ty))
  expect(txReversals).toBeLessThanOrEqual(1)
  expect(tyReversals).toBeLessThanOrEqual(1)
  // Movement episodes: runs of samples where the camera moved,
  // separated by at least two still samples. Two glides with a
  // stop between them is the post-request wiggle.
  let episodes = 0
  let stillRun = 2
  for (let i = 1; i < samples.length; i += 1) {
    const moved =
      Math.abs((samples[i]?.tx ?? 0) - (samples[i - 1]?.tx ?? 0)) >= 1.5 ||
      Math.abs((samples[i]?.ty ?? 0) - (samples[i - 1]?.ty ?? 0)) >= 1.5
    if (moved) {
      if (stillRun >= 2) episodes += 1
      stillRun = 0
    } else {
      stillRun += 1
    }
  }
  expect(episodes).toBeLessThanOrEqual(1)
})

test('changing depth while focussed reframes to the new neighbourhood', async ({ page }) => {
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/.well-known') {
      await route.fulfill(
        json({
          schema_version: 1,
          capabilities: { planning: true, skills: true, files: true, activity_stream: false },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      const depth = Number(url.searchParams.get('depth') ?? 1)
      const near = [
        {
          id: 'memory_101',
          type: 'memory',
          label: 'Depth centre memory',
          depth: 0,
          data: { id: 101, importance: 5 },
        },
        {
          id: 'memory_102',
          type: 'memory',
          label: 'Depth neighbour memory',
          depth: 1,
          data: { id: 102, importance: 5 },
        },
      ]
      const far =
        depth >= 3
          ? [201, 202, 203, 204].map((id) => ({
              id: `memory_${id}`,
              type: 'memory',
              label: `Depth far memory ${id}`,
              depth: 2,
              data: { id, importance: 5 },
            }))
          : []
      await route.fulfill(json({ nodes: [...near, ...far], edges: [], meta: { truncated: false } }))
      return
    }
    if (url.pathname === '/api/v1/memories/101') {
      await route.fulfill(
        json({
          id: 101,
          title: 'Depth centre memory',
          content: 'c',
          context: 'c',
          importance: 5,
          keywords: [],
          tags: [],
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?node=memory_101&depth=1')
  const graphContainer = page.locator('[data-graph-engine]')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  const settledZoom = async () => {
    let settled = ''
    await expect
      .poll(
        async () => {
          const first = await graphContainer.getAttribute('data-graph-camera')
          await page.waitForTimeout(350)
          const second = await graphContainer.getAttribute('data-graph-camera')
          settled = first !== null && first === second && first !== '1:0:0' ? first : ''
          return settled
        },
        { timeout: 15_000 },
      )
      .not.toBe('')
    return Number(settled.split(':')[0])
  }
  const beforeZoom = await settledZoom()
  const depth3 = page.getByRole('link', { name: 'Depth 3' })
  if (!(await depth3.isVisible().catch(() => false))) {
    await page.getByRole('button', { name: 'More actions' }).click()
  }
  await depth3.click()
  await expect(page).toHaveURL(/#\/graph\?node=memory_101&depth=3/)
  await expect(page.getByText('Depth far memory 201')).toBeVisible({ timeout: 15_000 })
  const afterZoom = await settledZoom()
  // The larger neighbourhood reframed itself; no manual zoom needed.
  expect(afterZoom).toBeLessThan(beforeZoom * 0.9)

  // Shrinking back to depth 1 reframes tighter once the smaller
  // neighbourhood has settled, again with no manual zoom.
  const depth1 = page.getByRole('link', { name: 'Depth 1' })
  if (!(await depth1.isVisible().catch(() => false))) {
    await page.getByRole('button', { name: 'More actions' }).click()
  }
  await depth1.click()
  // Depth 1 is the canonical default, so the address omits it.
  await expect(page).toHaveURL(/#\/graph\?node=memory_101($|&)/)
  await expect(page.getByText('Depth neighbour memory')).toBeVisible({ timeout: 15_000 })
  // The depth refit fires when the smaller neighbourhood settles
  // (engine stop), not when the depth changed, so wait for the
  // stop before measuring the shrunk framing. The settled
  // two-node bounds are not necessarily tighter than the larger
  // neighbourhood's (the layout forces settle them wide), so
  // assert the framing itself: the far nodes are gone from the
  // view and the camera sits on the shrunk neighbourhood's
  // settled centre (the origin for this symmetric stub), which
  // the pre-shrink camera was not centred on.
  await expect
    .poll(async () => graphContainer.getAttribute('data-graph-engine'), { timeout: 15_000 })
    .toBe('stopped')
  await expect(page.getByRole('button', { name: /Depth far memory/ })).toHaveCount(0)
  const shrunkCamera = await settledZoom()
  expect(shrunkCamera).toBeGreaterThan(0)
  const centre = (await graphContainer.getAttribute('data-graph-camera')) ?? ''
  const [, centreX, centreY] = centre.split(':').map(Number)
  expect(Math.abs(centreX ?? Number.POSITIVE_INFINITY)).toBeLessThan(60)
  expect(Math.abs(centreY ?? Number.POSITIVE_INFINITY)).toBeLessThan(60)
})

test('graph overview appends beyond one thousand without moving the camera', async ({ page }) => {
  test.setTimeout(120_000)
  const total = 1001
  const offsets: number[] = []
  let releaseRest: (() => void) | undefined
  const restGate = new Promise<void>((resolve) => {
    releaseRest = resolve
  })
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      const offset = Number(url.searchParams.get('offset') ?? 0)
      const limit = Number(url.searchParams.get('limit') ?? 100)
      offsets.push(offset)
      if (offset >= 100) await restGate
      const sliceCount = Math.min(limit, total - offset)
      const sliceNodes = Array.from({ length: sliceCount }, (_, index) => {
        const id = offset + index + 1
        return {
          id: `memory_${id}`,
          type: 'memory',
          label: `Effective page memory ${id}`,
          data: { id },
        }
      })
      await route.fulfill(
        json({
          nodes: [
            ...sliceNodes,
            { id: 'project_7', type: 'project', label: 'Effective page project', data: { id: 7 } },
          ],
          edges: [],
          meta: {
            memory_count: sliceCount,
            total_memory_count: total,
            offset,
            limit,
            has_more: offset + sliceCount < total,
            entity_count: 0,
            project_count: 1,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph')
  const graphContainer = page.locator('[data-graph-engine]')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 })
  await expect
    .poll(
      async () => {
        const first = await graphContainer.getAttribute('data-graph-camera')
        await page.waitForTimeout(300)
        const second = await graphContainer.getAttribute('data-graph-camera')
        return first !== null && first === second && first !== '1:0:0' ? first : 'unstable'
      },
      { timeout: 30_000 },
    )
    .not.toBe('unstable')
  const cameraBefore = await graphContainer.getAttribute('data-graph-camera')
  if (!cameraBefore) throw new Error('Canvas camera was not reported')
  releaseRest?.()
  await expectStripReadout(page, /1,002 nodes/, { timeout: 60_000 })
  // During load the camera frames the growing set (zoom shrinks as
  // pages land); after completion it is frozen.
  await page.waitForFunction(
    () =>
      document.querySelector('[data-graph-engine]')?.getAttribute('data-graph-engine') ===
      'stopped',
    null,
    { timeout: 30_000 },
  )
  // The settled refit glides the camera once the engine stops;
  // freeze only after two samples agree.
  await expect
    .poll(
      async () => {
        const firstSample = await graphContainer.getAttribute('data-graph-camera')
        await page.waitForTimeout(300)
        const secondSample = await graphContainer.getAttribute('data-graph-camera')
        return firstSample !== null && firstSample === secondSample ? firstSample : 'moving'
      },
      { timeout: 15_000 },
    )
    .not.toBe('moving')
  const cameraAfter = await graphContainer.getAttribute('data-graph-camera')
  const zoomOf = (value: string | null): number => Number(value?.split(':')[0] ?? '0')
  expect(zoomOf(cameraAfter)).toBeLessThan(zoomOf(cameraBefore))
  await page.waitForTimeout(600)
  expect(await graphContainer.getAttribute('data-graph-camera')).toBe(cameraAfter)
  expect([...offsets].sort((a, b) => a - b)).toEqual([
    0, 0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000,
  ])
})

test('graph overview fails visibly when pagination does not advance', async ({ page }) => {
  let graphRequests = 0
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      graphRequests += 1
      await route.fulfill(
        json({
          nodes: [
            { id: 'memory_1', type: 'memory', label: 'Repeated memory one', data: { id: 1 } },
            { id: 'memory_2', type: 'memory', label: 'Repeated memory two', data: { id: 2 } },
            { id: 'project_7', type: 'project', label: 'Project', data: { id: 7 } },
          ],
          edges: [],
          meta: {
            memory_count: 2,
            total_memory_count: 3,
            // Echo the requested offset so parallel type pages stay
            // consistent; the repeated nodes are what stops paging.
            offset: Number(url.searchParams.get('offset') ?? 0),
            limit: 2,
            has_more: true,
            entity_count: 0,
            project_count: 1,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph')
  await expect(page.getByRole('alert')).toContainText('pagination did not advance')
  await expect(page.locator('canvas')).toHaveCount(0)
  expect(graphRequests).toBe(3) // compact probe + two paginated attempts
})

test('tasks require plans when a graph project filter is active', async ({ page }) => {
  const requests: URL[] = []
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [{ id: 'project_2', type: 'project', label: 'Scoped project', data: { id: 2 } }],
          edges: [],
          meta: {
            memory_count: 0,
            total_memory_count: 0,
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
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?project=2&types=memory,project,task')
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByLabel('Include Task')).toBeDisabled()
  await expect(page.getByText(/Tasks require Plans when filtering by project/)).toBeVisible()
  const graphRequest = requests.find((url) => url.pathname === '/api/v1/graph')
  expect(graphRequest?.searchParams.get('node_types')).toBe(
    'memory,project,entity,document,code_artifact,file,skill,plan,task',
  )
})

test('graph overview ignores a late page after a node-type change', async ({ page }) => {
  let releaseFetch: (() => void) | undefined
  const fetchGate = new Promise<void>((resolve) => {
    releaseFetch = resolve
  })
  const graphRequests: string[] = []
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      graphRequests.push(url.searchParams.get('node_types') ?? '')
      await fetchGate
      await route.fulfill(
        json({
          nodes: [
            { id: 'memory_2', type: 'memory', label: 'Fresh overview memory', data: { id: 2 } },
            { id: 'project_7', type: 'project', label: 'Project', data: { id: 7 } },
            { id: 'file_5', type: 'file', label: 'fresh.txt', data: { id: 5 } },
          ],
          edges: [],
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
            file_count: 1,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  const firstRequest = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/graph'
  })
  await page.goto('/#/graph')
  await firstRequest
  await expect(page.getByLabel('Include File')).toBeEnabled()
  // Toggling a type mid-flight must not start a second walk: the
  // landed page is filtered locally to the new type set.
  await page.getByLabel('Include File').check()
  await page.waitForTimeout(300)
  expect(graphRequests).toHaveLength(1)
  releaseFetch?.()
  await expect(page.getByText('Fresh overview memory')).toBeVisible()
  await expect(page.getByText('fresh.txt')).toBeVisible()
  await expect(page.getByText('Stale overview memory')).toHaveCount(0)
  expect(graphRequests).toHaveLength(2) // compact probe + paginated page after release
})

test('graph overview stops pagination after access is denied', async ({ page }) => {
  const offsets: string[] = []
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      // The compact probe is discarded by the loader on this stub; keep
      // the denied-paging bookkeeping about paginated requests only.
      if (url.searchParams.get('projection') !== 'compact') {
        offsets.push(url.searchParams.get('offset') ?? '')
      }
      if (offsets.length > 1) {
        await route.fulfill(json({ error: 'Denied' }, 403))
        return
      }
      await route.fulfill(
        json({
          nodes: [
            { id: 'memory_1', type: 'memory', label: 'Denied memory', data: { id: 1 } },
            { id: 'memory_2', type: 'memory', label: 'Denied memory two', data: { id: 2 } },
            { id: 'project_7', type: 'project', label: 'Project', data: { id: 7 } },
          ],
          edges: [],
          meta: {
            memory_count: 2,
            total_memory_count: 4,
            offset: 0,
            limit: 2,
            has_more: true,
            entity_count: 0,
            project_count: 1,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph')
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible()
  expect(offsets).toEqual(['0', '2'])
})

test('overview highlights every incident returned link for source and target nodes', async ({
  page,
}) => {
  const requests: URL[] = []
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
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_1',
              type: 'memory',
              label: 'Synthetic source memory',
              data: { id: 1, importance: 5 },
            },
            {
              id: 'project_7',
              type: 'project',
              label: 'Synthetic project Alpha',
              data: { id: 7, name: 'Synthetic project Alpha', status: 'active' },
            },
            {
              id: 'entity_9',
              type: 'entity',
              label: 'Synthetic source entity',
              data: { id: 9, name: 'Synthetic source entity', entity_type: 'System' },
            },
          ],
          edges: [
            {
              id: 'memory_1_project_7',
              source: 'memory_1',
              target: 'project_7',
              type: 'memory_project',
            },
            {
              id: 'entity_9_memory_1',
              source: 'entity_9',
              target: 'memory_1',
              type: 'entity_memory',
            },
          ],
          meta: {
            memory_count: 1,
            total_memory_count: 1,
            offset: 0,
            limit: 100,
            has_more: false,
            entity_count: 1,
            project_count: 1,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 2,
          },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/memories/1') {
      await route.fulfill(
        json({
          id: 1,
          title: 'Synthetic source memory',
          content: 'Source memory detail.',
          importance: 5,
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?types=memory,project,entity')
  const canvas = page.locator('canvas')
  const graphContainer = page.locator('[data-graph-engine]')
  await expect(canvas).toBeVisible({ timeout: 15_000 })
  await expect(graphContainer).toHaveAttribute('data-graph-engine', 'stopped', {
    timeout: 15_000,
  })
  // The entity may settle under the taller top-left cluster (the
  // legends now live there); pan downward until its centre hits
  // the canvas rather than the card, then capture baselines.
  const earlyBox = await canvas.boundingBox()
  if (!earlyBox) throw new Error('Canvas has no box')
  let entity = await findStableCopperCentroid(page)
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const hitTag = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.tagName ?? '',
      {
        x: earlyBox.x + (entity.x * earlyBox.width) / entity.width,
        y: earlyBox.y + (entity.y * earlyBox.height) / entity.height,
      },
    )
    if (hitTag === 'CANVAS') break
    const panStartX = earlyBox.x + earlyBox.width - 32
    const panStartY = earlyBox.y + earlyBox.height / 2
    await page.mouse.move(panStartX, panStartY)
    await page.mouse.down()
    await page.mouse.move(panStartX, panStartY + 150, { steps: 8 })
    await page.mouse.up()
    entity = await findStableCopperCentroid(page)
  }
  await expect
    .poll(
      async () => {
        const first = await graphContainer.getAttribute('data-graph-camera')
        await page.waitForTimeout(300)
        const second = await graphContainer.getAttribute('data-graph-camera')
        return first !== null && first === second && first !== '1:0:0' ? first : 'unstable'
      },
      { timeout: 30_000 },
    )
    .not.toBe('unstable')
  const camera = await graphContainer.getAttribute('data-graph-camera')
  expect(camera).not.toBeNull()
  // A pan drag may have selected a node (and panned to it); re-frame
  // so every endpoint is in view for the hover assertions below.
  {
    const reframe = page.getByRole('button', { name: 'Re-frame graph' })
    if (await reframe.isVisible().catch(() => false)) {
      await reframe.click()
    } else {
      await page.getByRole('button', { name: 'More actions' }).click()
      await reframe.click()
    }
  }
  await page.waitForTimeout(800)
  entity = await findStableCopperCentroid(page)
  const memory = await findStableMemoryCentroid(page)
  const project = await findStableProjectCentroid(page)
  const box = await canvas.boundingBox()
  if (!box) throw new Error('Canvas has no box')
  const memoryProjectBaseline = await lineWarmPixels(page, memory, project)
  const entityMemoryBaseline = await lineWarmPixels(page, entity, memory)
  expect(memoryProjectBaseline).toBeLessThanOrEqual(2)
  expect(entityMemoryBaseline).toBeLessThanOrEqual(2)
  if (!camera) throw new Error('Canvas camera was not reported')
  const zoom = Number(camera.split(':')[0])
  const projectRadius = Math.max(9, 4.5 / zoom)
  const ringRadius = (projectRadius + 3.5) * zoom
  const ringPoints = [
    { x: project.x - ringRadius, y: project.y },
    { x: project.x + ringRadius, y: project.y },
    { x: project.x, y: project.y - ringRadius },
  ].filter(
    (point) =>
      point.x >= 6 && point.y >= 6 && point.x < project.width - 6 && point.y < project.height - 6,
  )
  if (ringPoints.length === 0) throw new Error('No project ring sample point')
  const ringGreen = async (): Promise<number> => {
    let maximum = 0
    for (const point of ringPoints) {
      maximum = Math.max(maximum, await maxGreenNear(page, point.x, point.y))
    }
    return maximum
  }
  const projectRingBefore = await ringGreen()

  const moveTo = async (node: CopperCentroid): Promise<void> => {
    await page.mouse.move(
      box.x + (node.x * box.width) / node.width,
      box.y + (node.y * box.height) / node.height,
    )
  }

  await moveTo(memory)
  await expect(page.getByText('Synthetic source memory · memory', { exact: true })).toBeVisible()
  // Nodes keep drifting slowly on the taller canvas, so each poll
  // re-samples the endpoints before counting warm pixels between them.
  const freshWarm = async (
    findFirst: typeof findMemoryCentroid,
    findSecond: typeof findMemoryCentroid,
  ) => {
    const first = await findFirst(page)
    const second = await findSecond(page)
    if (!first || !second) return 0
    return lineWarmPixels(page, first, second)
  }
  await expect
    .poll(async () => freshWarm(findMemoryCentroid, findProjectCentroid), { timeout: 15_000 })
    .toBeGreaterThan(memoryProjectBaseline + 20)
  await expect
    .poll(async () => freshWarm(findCopperCentroid, findMemoryCentroid), { timeout: 15_000 })
    .toBeGreaterThan(entityMemoryBaseline + 20)
  await expect.poll(ringGreen).toBeGreaterThan(projectRingBefore + 20)
  // No camera assert here: a pan drag may have selected a node, and selection now pans by design.

  await moveTo(entity)
  await expect(page.getByText('Synthetic source entity · entity', { exact: true })).toBeVisible()
  await expect
    .poll(async () => lineWarmPixels(page, entity, memory))
    .toBeGreaterThan(entityMemoryBaseline + 20)

  await page.mouse.move(box.x + box.width / 2, box.y + 40)
  await expect
    .poll(async () => lineWarmPixels(page, memory, project))
    .toBeLessThanOrEqual(memoryProjectBaseline + 5)
  await expect
    .poll(async () => lineWarmPixels(page, entity, memory))
    .toBeLessThanOrEqual(entityMemoryBaseline + 5)

  if ((await page.getByRole('button', { name: 'Close inspector' }).count()) > 0) {
    await page.getByRole('button', { name: 'Close inspector' }).click()
  }
  await page.getByRole('button', { name: 'Synthetic source memory Memory', exact: true }).click()
  await expect(page.getByText('Source memory detail.')).toBeVisible()
  await expect(page).toHaveURL(
    /#\/graph\?types=memory%2Cproject%2Centity&browser=memories&browserId=\d+$/,
  )
  // Selecting panned the camera to the memory node.
  const cameraAfterSelect = await graphContainer.getAttribute('data-graph-camera')
  const centreDist = (a: string | null, b: string | null): number => {
    const parse = (v: string | null) => (v ?? '').split(':').map(Number)
    const [, ax, ay] = parse(a)
    const [, bx, by] = parse(b)
    return Math.hypot((ax ?? 0) - (bx ?? 0), (ay ?? 0) - (by ?? 0))
  }
  expect(centreDist(cameraAfterSelect, camera)).toBeGreaterThan(0)
  // Re-frame so every endpoint is in view for the selection warm polls.
  {
    const reframe = page.getByRole('button', { name: 'Re-frame graph' })
    if (await reframe.isVisible().catch(() => false)) {
      await reframe.click()
    } else {
      await page.getByRole('button', { name: 'More actions' }).click()
      await reframe.click()
    }
  }
  await page.waitForTimeout(800)
  const cameraReframed = await graphContainer.getAttribute('data-graph-camera')
  await expect
    .poll(async () => freshWarm(findMemoryCentroid, findProjectCentroid), { timeout: 15_000 })
    .toBeGreaterThan(memoryProjectBaseline + 20)
  await expect
    .poll(async () => freshWarm(findCopperCentroid, findMemoryCentroid), { timeout: 15_000 })
    .toBeGreaterThan(entityMemoryBaseline + 20)
  expect(requests.filter((url) => url.pathname === '/api/v1/graph')).toHaveLength(2) // compact probe + paginated page
  expect(requests.some((url) => url.pathname === '/api/v1/graph/subgraph')).toBe(false)

  await page.setViewportSize({ width: 1100, height: 900 })
  // Resize does not re-pan: compare parsed centres at float precision.
  await expect
    .poll(async () => {
      const now = await graphContainer.getAttribute('data-graph-camera')
      const round6 = (v: string | null): string =>
        (v ?? '')
          .split(':')
          .map((part) => String(Math.round(Number(part) * 1e6) / 1e6))
          .join(':')
      return round6(now) === round6(cameraReframed)
    })
    .toBe(true)
})

test('overview highlights a returned link when hovering its target project', async ({ page }) => {
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_1',
              type: 'memory',
              label: 'Synthetic source memory',
              data: { id: 1, importance: 5 },
            },
            {
              id: 'project_7',
              type: 'project',
              label: 'Synthetic target project',
              data: { id: 7, name: 'Synthetic target project', status: 'active' },
            },
          ],
          edges: [
            {
              id: 'memory_1_project_7',
              source: 'memory_1',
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
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/memories/1') {
      await route.fulfill(
        json({ id: 1, title: 'Synthetic source memory', content: 'Target hover detail.' }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph')
  const canvas = page.locator('canvas')
  const graphContainer = page.locator('[data-graph-engine]')
  await expect(canvas).toBeVisible({ timeout: 15_000 })
  await expect(graphContainer).toHaveAttribute('data-graph-engine', 'stopped', {
    timeout: 15_000,
  })
  await expect
    .poll(
      async () => {
        const first = await graphContainer.getAttribute('data-graph-camera')
        await page.waitForTimeout(300)
        const second = await graphContainer.getAttribute('data-graph-camera')
        return first !== null && first === second && first !== '1:0:0' ? first : 'unstable'
      },
      { timeout: 30_000 },
    )
    .not.toBe('unstable')
  const memory = await findStableMemoryCentroid(page)
  const project = await findStableProjectCentroid(page)
  const box = await canvas.boundingBox()
  if (!box) throw new Error('Canvas has no box')
  const baseline = await lineWarmPixels(page, memory, project)
  expect(baseline).toBeLessThanOrEqual(2)
  const moveTo = async (node: CopperCentroid): Promise<void> => {
    await page.mouse.move(
      box.x + (node.x * box.width) / node.width,
      box.y + (node.y * box.height) / node.height,
    )
  }

  await expect
    .poll(
      async () => {
        const first = await graphContainer.getAttribute('data-graph-camera')
        await page.waitForTimeout(500)
        const second = await graphContainer.getAttribute('data-graph-camera')
        return first !== null && first === second ? first : 'unstable'
      },
      { timeout: 15_000 },
    )
    .not.toBe('unstable')
  const camera = await graphContainer.getAttribute('data-graph-camera')
  await moveTo(project)
  await expect(page.getByText('Synthetic target project · project', { exact: true })).toBeVisible()
  const freshWarm1810 = async () => {
    const first = await findMemoryCentroid(page)
    const second = await findProjectCentroid(page)
    if (!first || !second) return 0
    return lineWarmPixels(page, first, second)
  }
  await expect.poll(freshWarm1810).toBeGreaterThan(baseline + 20)
  await expect(graphContainer).toHaveAttribute('data-graph-camera', camera ?? '')

  await page.getByRole('button', { name: 'Synthetic source memory Memory', exact: true }).click()
  await expect(page.getByText('Target hover detail.')).toBeVisible()
  // Selection pans the camera to the memory node (pan-on-select);
  // capture that camera before reframing both nodes back into view.
  const cameraAfterSelect = await graphContainer.getAttribute('data-graph-camera')
  {
    const reframe = page.getByRole('button', { name: 'Re-frame graph' })
    if (await reframe.isVisible().catch(() => false)) {
      await reframe.click()
    } else {
      await page.getByRole('button', { name: 'More actions' }).click()
      await reframe.click()
    }
  }
  await expect.poll(freshWarm1810).toBeGreaterThan(baseline + 20)
  const centreOf = (v: string | null): [number, number] =>
    (v ?? '').split(':').slice(1).map(Number) as [number, number]
  const [ax, ay] = centreOf(cameraAfterSelect)
  const [bx, by] = centreOf(camera)
  expect(Math.hypot(ax - bx, ay - by)).toBeGreaterThan(5)
})

test('overview fits 1,500 memories loaded through concurrent paging', async ({ page }) => {
  const total = 1500
  const allNodes = Array.from({ length: total }, (_, index) => ({
    id: `memory_${50000 + index}`,
    type: 'memory',
    label: `Scaled overview memory ${index}`,
    data: { id: 50000 + index },
  }))
  const offsets: number[] = []
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      const offset = Number(url.searchParams.get('offset') ?? 0)
      offsets.push(offset)
      const pageNodes = allNodes.slice(offset, offset + 100)
      await route.fulfill(
        json({
          nodes: pageNodes,
          edges: [],
          meta: {
            memory_count: pageNodes.length,
            total_memory_count: total,
            offset,
            limit: 100,
            has_more: offset + pageNodes.length < total,
            entity_count: 0,
            project_count: 0,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph')
  const graphContainer = page.locator('[data-graph-engine]')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect(graphContainer).toHaveAttribute('data-graph-engine', 'stopped', {
    timeout: 30_000,
  })
  await expect
    .poll(
      async () => {
        const first = await graphContainer.getAttribute('data-graph-camera')
        await page.waitForTimeout(300)
        const second = await graphContainer.getAttribute('data-graph-camera')
        return first !== null && first === second && first !== '1:0:0' ? first : 'unstable'
      },
      { timeout: 30_000 },
    )
    .not.toBe('unstable')
  const cameraBefore = await graphContainer.getAttribute('data-graph-camera')
  if (!cameraBefore) throw new Error('Canvas camera was not reported')
  // Concurrent paging appends the remaining 100-node pages; the
  // camera authority keeps the first sample's fit throughout.
  // Arrival order races under concurrency, so offsets compare sorted.
  await expectStripReadout(page, /1,500 nodes/)
  expect([...offsets].sort((a, b) => a - b)).toEqual([
    0,
    ...Array.from({ length: 15 }, (_, index) => index * 100),
  ])
  expect(await graphContainer.getAttribute('data-graph-camera')).toBe(cameraBefore)
  const ink = await measureInkBox(page)
  // The canvas is now wider than tall, so the fit is height-constrained:
  // ink width tracks canvas height, not canvas width. Appended mass may
  // extend past the first sample's fit bounds (camera authority), so
  // edge-clipping asserts are replaced by substantial-coverage asserts.
  expect(ink.width).toBeGreaterThan(ink.canvasHeight * 0.4)
  expect(ink.height).toBeGreaterThan(ink.canvasHeight * 0.4)
})

test('overview selection opens detail without replacing the overview', async ({ page }) => {
  const requests: URL[] = []
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_1',
              type: 'memory',
              label: 'Synthetic focus memory',
              data: { id: 1, importance: 5 },
            },
            { id: 'project_7', type: 'project', label: 'Focus project', data: { id: 7 } },
          ],
          edges: [
            {
              id: 'memory_1_project_7',
              source: 'memory_1',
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
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/memories/1') {
      await route.fulfill(
        json({
          id: 1,
          title: 'Synthetic focus memory',
          content: 'Focus memory content.',
          importance: 5,
          tags: [],
          project_ids: [7],
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_1',
              type: 'memory',
              label: 'Synthetic focus memory',
              depth: 0,
              data: { importance: 5 },
            },
          ],
          edges: [],
          meta: {
            center_node_id: 'memory_1',
            depth: 1,
            node_types: ['memory'],
            max_nodes: 100,
            edge_count: 0,
            truncated: false,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  expect(requests.some((url) => url.pathname === '/api/v1/graph/subgraph')).toBe(false)
  await page.getByRole('button', { name: /Synthetic focus memory/ }).click()
  await expect(page.getByRole('heading', { name: 'Synthetic focus memory' })).toBeVisible()
  await expect(page.getByText('Focus memory content.')).toBeVisible()
  await expect(page).toHaveURL(/#\/graph\?browser=memories&browserId=1$/)
  expect(requests.some((url) => url.pathname === '/api/v1/graph/subgraph')).toBe(false)
  await expect(page.getByRole('link', { name: 'Focus neighbourhood' })).toHaveAttribute(
    'href',
    '#/graph?node=memory_1&browser=memories&browserId=1',
  )
  await expect(page.getByRole('link', { name: 'Forgetful home' })).toHaveAttribute(
    'href',
    '#/graph',
  )

  const focusRequest = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/graph/subgraph'
  })
  await page.getByRole('link', { name: 'Focus neighbourhood' }).click()
  await focusRequest
  await expect(page.getByRole('heading', { name: 'Graph around memory #1' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('link', { name: 'Return to graph' })).toHaveAttribute(
    'href',
    '#/graph',
  )
  await page.getByRole('link', { name: 'Return to graph' }).click()
  await expect(page).toHaveURL(/#\/graph$/)
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
})

test('focuses an entity node from the overview', async ({ page }) => {
  const requests: URL[] = []
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'entity_9',
              type: 'entity',
              label: 'Focusable entity',
              data: { id: 9, name: 'Focusable entity', entity_type: 'System' },
            },
            {
              id: 'memory_1',
              type: 'memory',
              label: 'Linked memory',
              data: { id: 1, importance: 5 },
            },
          ],
          edges: [
            {
              id: 'entity_9_memory_1',
              source: 'entity_9',
              target: 'memory_1',
              type: 'entity_memory',
            },
          ],
          meta: {
            memory_count: 1,
            total_memory_count: 1,
            offset: 0,
            limit: 100,
            has_more: false,
            entity_count: 1,
            project_count: 0,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 1,
          },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/entities/9') {
      await route.fulfill(
        json({ id: 9, name: 'Focusable entity', entity_type: 'System', notes: 'Entity notes.' }),
      )
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'entity_9',
              type: 'entity',
              label: 'Focusable entity',
              depth: 0,
              data: { id: 9, name: 'Focusable entity', entity_type: 'System' },
            },
          ],
          edges: [],
          meta: {
            center_node_id: 'entity_9',
            depth: 1,
            node_types: [],
            max_nodes: 100,
            edge_count: 0,
            truncated: false,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?types=entity')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: /Focusable entity/ }).click()
  await expect(page.getByText('Entity notes.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Focus neighbourhood' })).toHaveAttribute(
    'href',
    '#/graph?node=entity_9&types=memory%2Cproject%2Centity&browser=entities&browserId=9',
  )

  await page.getByRole('link', { name: 'Focus neighbourhood' }).click()
  await expect(page.getByRole('heading', { name: 'Graph around entity #9' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  const subgraph = requests.find((url) => url.pathname === '/api/v1/graph/subgraph')
  expect(subgraph?.searchParams.get('node_id')).toBe('entity_9')
  await expect(page.getByRole('link', { name: 'Back to memories' })).toHaveCount(0)
  await page.getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('link', { name: 'Depth 2' })).toHaveAttribute(
    'href',
    '#/graph?node=entity_9&depth=2&types=memory%2Cproject%2Centity&browser=entities&browserId=9',
  )
})

test('overview remains usable and contains long detail text at 390px', async ({ page }) => {
  const longName = `Project${'P'.repeat(170)}`
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [
            { id: 'memory_1', type: 'memory', label: `Memory${'M'.repeat(120)}`, data: { id: 1 } },
            { id: 'project_7', type: 'project', label: longName, data: { id: 7 } },
          ],
          edges: [],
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
            edge_count: 0,
          },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/projects/7') {
      await route.fulfill(json({ id: 7, name: longName, description: 'Long project detail.' }))
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph')
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Toggle in this view panel' }).click()
  await page.getByRole('button', { name: new RegExp(longName) }).click()
  const heading = page.getByRole('heading', { name: longName, exact: true })
  await expect(heading).toBeVisible()
  const metrics = await heading.evaluate((element) => {
    const main = element.closest('main')
    if (!main) throw new Error('Main container missing')
    const box = main.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(element)
    const rectangles = [...range.getClientRects()].filter((rect) => rect.width > 0)
    return {
      fits: rectangles.every((rect) => rect.left >= box.left - 1 && rect.right <= box.right + 1),
      lines: rectangles.length,
    }
  })
  expect(metrics.fits).toBe(true)
  expect(metrics.lines).toBeGreaterThan(1)
  let overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(1)
  await page.setViewportSize({ width: 1024, height: 900 })
  await expect(page.locator('canvas')).toBeVisible()
  overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(1)
})

test('offline health does not gate the graph overview read', async ({ page }) => {
  const requests: URL[] = []
  await page.route('**/health', (route) => route.fulfill(json({ error: 'offline' }, 503)))
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [
            { id: 'memory_1', type: 'memory', label: 'Offline memory', data: { id: 1 } },
            { id: 'project_7', type: 'project', label: 'Offline project', data: { id: 7 } },
          ],
          edges: [],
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
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph')
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  expect(requests.some((url) => url.pathname === '/api/v1/graph')).toBe(true)
})

test('graph overview refreshes on demand without polling', async ({ page }) => {
  let phase = 0
  let graphRequests = 0
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      graphRequests += 1
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_1',
              type: 'memory',
              label: phase === 0 ? 'Initial overview memory' : 'Refreshed overview memory',
              data: { id: 1 },
            },
            { id: 'project_7', type: 'project', label: 'Refresh project', data: { id: 7 } },
          ],
          edges: [],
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
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph')
  await expect(page.getByText('Initial overview memory')).toBeVisible({ timeout: 15_000 })
  expect(graphRequests).toBe(2) // compact probe + first paginated page
  await page.clock.install()
  phase = 1
  const refreshRequest = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/graph' && url.searchParams.get('offset') === '0'
  })
  await clickStrip(page, 'Refresh overview')
  await refreshRequest
  await expect(page.getByText('Refreshed overview memory')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('Initial overview memory')).toHaveCount(0)
  expect(graphRequests).toBe(3)
  await page.clock.fastForward(5000)
  expect(graphRequests).toBe(3)
})

test('live activity writes appear in the graph without a reload', async ({ page }) => {
  await page.addInitScript(() => {
    class MockEventSource {
      static CONNECTING = 0
      static OPEN = 1
      static CLOSED = 2
      readyState = 0
      onopen: ((event: Event) => void) | null = null
      onerror: ((event: Event) => void) | null = null
      private listeners = new Map<string, Array<(event: Event) => void>>()
      constructor(public url: string) {
        ;(window as unknown as { __sources: unknown[] }).__sources.push(this)
      }
      addEventListener(type: string, listener: (event: Event) => void) {
        const list = this.listeners.get(type) ?? []
        list.push(listener)
        this.listeners.set(type, list)
      }
      removeEventListener(type: string, listener: (event: Event) => void) {
        this.listeners.set(
          type,
          (this.listeners.get(type) ?? []).filter((l) => l !== listener),
        )
      }
      close() {
        this.readyState = 2
      }
      dispatch(type: string, data?: string) {
        const event = new MessageEvent(type, { data })
        if (type === 'open') this.onopen?.(event)
        for (const l of this.listeners.get(type) ?? []) l(event)
      }
    }
    ;(window as unknown as { __sources: unknown[] }).__sources = []
    ;(window as unknown as { EventSource: unknown }).EventSource = MockEventSource
  })
  await page.route('**/.well-known', (route) =>
    route.fulfill(
      json({
        schema_version: 1,
        capabilities: {
          planning: true,
          skills: true,
          files: true,
          activity_stream: true,
          sessions: false,
          rest_writes: false,
        },
      }),
    ),
  )
  let graphRequests = 0
  const memoryNode = (id: number, label: string) => ({
    id: `memory_${id}`,
    type: 'memory',
    label,
    data: { id, importance: 5 },
  })
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }

    if (url.pathname === '/api/v1/graph') {
      graphRequests += 1
      await route.fulfill(
        json({
          nodes: [
            memoryNode(101, 'Synthetic graph memory'),
            { id: 'project_7', type: 'project', label: 'Synthetic graph project', data: { id: 7 } },
          ],
          edges: [],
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
            edge_count: 0,
          },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      const centre = url.searchParams.get('node_id')
      const nodes =
        centre === 'memory_902'
          ? [memoryNode(902, 'Live created memory'), memoryNode(101, 'Synthetic graph memory')]
          : centre === 'entity_9017'
            ? [
                {
                  id: 'entity_9017',
                  type: 'entity',
                  label: 'Live created entity',
                  data: { id: 9017 },
                },
                memoryNode(101, 'Synthetic graph memory'),
              ]
            : centre === 'entity_9017'
              ? []
              : [memoryNode(101, 'Synthetic graph memory')]
      await route.fulfill(
        json({
          nodes,
          edges:
            centre === 'memory_902'
              ? [
                  {
                    id: 'memory_902_memory_101',
                    source: 'memory_902',
                    target: 'memory_101',
                    type: 'memory_link',
                    data: null,
                  },
                ]
              : [],
          meta: { truncated: false },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/memories/902') {
      await route.fulfill(
        json({
          id: 902,
          title: 'Live renamed memory',
          content: 'live content',
          context: 'live context',
          importance: 5,
          keywords: [],
          tags: [],
          project_id: 7,
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/memories/101') {
      await route.fulfill(
        json({
          id: 101,
          title: 'Synthetic graph memory',
          content: 'c',
          context: 'c',
          importance: 5,
          keywords: [],
          tags: [],
          project_id: 7,
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })
  await page.goto('/#/graph?types=memory,project,entity')
  await expect(page.getByText('Synthetic graph memory')).toBeVisible({ timeout: 15_000 })
  await page.waitForFunction(
    () => (window as unknown as { __sources: unknown[] }).__sources.length >= 1,
    undefined,
    { polling: 200 },
  )
  const initialGraphRequests = graphRequests
  let streamOpened = false
  const dispatch = (frame: Record<string, unknown>) =>
    page
      .evaluate(
        ({ data, open }: { data: Record<string, unknown>; open: boolean }) => {
          const sources = (
            window as unknown as { __sources: Array<{ dispatch: (t: string, d?: string) => void }> }
          ).__sources
          const source = sources[sources.length - 1]
          if (open) source?.dispatch('open')
          source?.dispatch('activity', JSON.stringify(data))
        },
        { data: frame, open: !streamOpened },
      )
      .then(() => {
        streamOpened = true
      })
  await dispatch({
    seq: 1,
    entity_type: 'memory',
    entity_id: 902,
    action: 'created',
    snapshot: {
      id: 902,
      title: 'Live created memory',
      content: 'live content',
      context: 'live context',
      importance: 5,
      keywords: [],
      tags: [],
      project_id: 7,
    },
    created_at: '2026-01-03T00:00:00Z',
  })
  await expect(page.getByText('Live created memory')).toBeVisible({ timeout: 10_000 })
  await dispatch({
    seq: 2,
    entity_type: 'memory',
    entity_id: 902,
    action: 'updated',
    snapshot: {
      id: 902,
      title: 'Live renamed memory',
      content: 'live content v2',
      context: 'live context',
      importance: 6,
      keywords: [],
      tags: [],
      project_id: 7,
    },
    created_at: '2026-01-03T00:00:00Z',
  })
  await dispatch({
    seq: 3,
    entity_type: 'entity',
    entity_id: 9017,
    action: 'created',
    snapshot: { id: 9017, name: 'Live created entity', entity_type: 'Team', description: '' },
    created_at: '2026-01-03T00:00:00Z',
  })
  await expect(page.getByText('Live renamed memory')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText('Live created entity')).toBeVisible({ timeout: 10_000 })
  await dispatch({
    seq: 4,
    entity_type: 'memory',
    entity_id: 902,
    action: 'deleted',
    snapshot: { id: 902, title: 'Live renamed memory' },
    created_at: '2026-01-03T00:00:00Z',
  })
  await expect(page.getByText('Live renamed memory')).toHaveCount(0, { timeout: 10_000 })
  // No full overview reload at any point: only the initial load ran.
  expect(graphRequests).toBe(initialGraphRequests)
})

test('authentication required stops graph reads', async ({ page }) => {
  const requests: URL[] = []
  page.on('request', (request) => requests.push(new URL(request.url())))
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
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: true, authMode: 'required' }))
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph')
  await expect(page.getByRole('main').getByText('Sign-in required')).toBeVisible()
  expect(requests.some((url) => url.pathname === '/api/v1/graph')).toBe(false)
})

test('overview core visibility hides nodes and incident edges without refetching', async ({
  page,
}) => {
  const requests: URL[] = []
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [
            { id: 'memory_1', type: 'memory', label: 'Visible memory', data: { id: 1 } },
            { id: 'project_7', type: 'project', label: 'Visible project', data: { id: 7 } },
          ],
          edges: [
            {
              id: 'memory_1_project_7',
              source: 'memory_1',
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
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph')
  await expect(page.getByText('Visible memory')).toBeVisible({ timeout: 15_000 })
  const memoryToggle = page.getByRole('checkbox', { name: 'Memory', exact: true })
  const projectToggle = page.getByRole('checkbox', { name: 'Project', exact: true })
  await expect(memoryToggle).toBeEnabled()
  await expect(memoryToggle).toBeChecked()
  await expect(projectToggle).toBeEnabled()
  await expect(projectToggle).toBeChecked()
  expect(requests.filter((url) => url.pathname === '/api/v1/graph')).toHaveLength(2) // compact probe + paginated page
  expect(
    requests.find((url) => url.pathname === '/api/v1/graph')?.searchParams.get('node_types'),
  ).toBe('memory,project,entity,document,code_artifact,file,skill,plan,task')

  await memoryToggle.uncheck()
  await expect(page).toHaveURL(/#\/graph\?hide=memory$/)
  await expect(page.getByRole('button', { name: /Visible memory/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Visible project/ })).toBeVisible()
  await expectStripReadout(page, /1 nodes/)
  await expectStripReadout(page, /0 edges?/)
  expect(requests.filter((url) => url.pathname === '/api/v1/graph')).toHaveLength(2) // compact probe + paginated page

  await projectToggle.uncheck()
  await expect(page).toHaveURL(/#\/graph\?hide=memory%2Cproject$/)
  await expect(page.getByText('No visible nodes', { exact: true })).toBeVisible()
  await expect(page.getByText('No graph records', { exact: true })).toHaveCount(0)
  await expectStripReadout(page, /0 nodes/)
  await expectStripReadout(page, /0 edges?/)
  expect(requests.filter((url) => url.pathname === '/api/v1/graph')).toHaveLength(2) // compact probe + paginated page

  await memoryToggle.check()
  await projectToggle.check()
  await expect(page).toHaveURL(/#\/graph$/)
  await expect(page.getByRole('button', { name: /Visible memory/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Visible project/ })).toBeVisible()
  await expectStripReadout(page, /2 nodes/)
  await expect(page.getByText(/1 edge/)).toBeVisible()
  expect(requests.filter((url) => url.pathname === '/api/v1/graph')).toHaveLength(2) // compact probe + paginated page
})

test('hiding a selected core node cancels and clears its detail', async ({ page }) => {
  const requests: URL[] = []
  let releaseDetail: (() => void) | undefined
  const detailGate = new Promise<void>((resolve) => {
    releaseDetail = resolve
  })
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [
            { id: 'memory_1', type: 'memory', label: 'Cancelled memory', data: { id: 1 } },
            { id: 'project_7', type: 'project', label: 'Surviving project', data: { id: 7 } },
          ],
          edges: [],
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
            edge_count: 0,
          },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/memories/1') {
      await detailGate
      await route
        .fulfill(json({ id: 1, title: 'Cancelled memory', content: 'Should not appear.' }))
        .catch(() => undefined)
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph')
  await expect(page.getByText('Cancelled memory')).toBeVisible({ timeout: 15_000 })
  const detailRequest = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/memories/1'
  })
  await page.getByRole('button', { name: 'Cancelled memory Memory', exact: true }).click()
  await detailRequest
  await page.getByRole('checkbox', { name: 'Memory', exact: true }).uncheck()
  await expect(page.getByText('Cancelled memory')).toHaveCount(0)
  await expect(page.getByText('Select a node to inspect its record.')).toBeVisible()
  releaseDetail?.()
  await expect(page.getByText('Should not appear.')).toHaveCount(0)
  expect(requests.filter((url) => url.pathname === '/api/v1/graph')).toHaveLength(2) // compact probe + paginated page
})

test('hiding projects keeps project-scoped documents and code from typed edges', async ({
  page,
}) => {
  const requests: URL[] = []
  const nodes = [
    { id: 'memory_2', type: 'memory', label: 'Scoped memory', data: { id: 2 } },
    { id: 'project_1', type: 'project', label: 'Foreign project', data: { id: 1 } },
    { id: 'project_2', type: 'project', label: 'Scoped project', data: { id: 2 } },
    {
      id: 'document_1',
      type: 'document',
      label: 'Foreign document',
      data: { id: 1, title: 'Foreign document', document_type: 'note', tags: [] },
    },
    {
      id: 'document_2',
      type: 'document',
      label: 'Scoped document',
      data: { id: 2, title: 'Scoped document', document_type: 'note', tags: [] },
    },
    {
      id: 'code_artifact_1',
      type: 'code_artifact',
      label: 'Foreign code',
      data: { id: 1, title: 'Foreign code', language: 'typescript', tags: [] },
    },
    {
      id: 'code_artifact_2',
      type: 'code_artifact',
      label: 'Scoped code',
      data: { id: 2, title: 'Scoped code', language: 'typescript', tags: [] },
    },
  ]
  const edges = [
    ['memory_2_project_2', 'memory_2', 'project_2', 'memory_project'],
    ['document_1_project_1', 'document_1', 'project_1', 'document_project'],
    ['document_2_project_2', 'document_2', 'project_2', 'document_project'],
    ['code_artifact_1_project_1', 'code_artifact_1', 'project_1', 'code_artifact_project'],
    ['code_artifact_2_project_2', 'code_artifact_2', 'project_2', 'code_artifact_project'],
  ].map(([id, source, target, type]) => ({ id, source, target, type }))
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes,
          edges,
          meta: {
            memory_count: 1,
            total_memory_count: 1,
            offset: 0,
            limit: 100,
            has_more: false,
            entity_count: 0,
            project_count: 2,
            document_count: 2,
            code_artifact_count: 2,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: edges.length,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?project=2&types=document,code_artifact&hide=project')
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect(page).toHaveURL(/project=2/)
  await expect(page.getByRole('button', { name: /Scoped memory/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Scoped document/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Scoped code/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Foreign document/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Foreign code/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Scoped project/ })).toHaveCount(0)
  await expectStripReadout(page, /3 nodes/)
  await expectStripReadout(page, /0 edges?/)

  await page.getByRole('checkbox', { name: 'Project', exact: true }).check()
  await expect(page.getByRole('button', { name: /Scoped project/ })).toBeVisible()
  await expectStripReadout(page, /4 nodes/)
  await expectStripReadout(page, /3 edges?/)
  await expect(page.getByRole('button', { name: /Foreign document/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Foreign code/ })).toHaveCount(0)
  expect(requests.filter((url) => url.pathname === '/api/v1/graph')).toHaveLength(2) // compact probe + paginated page
  expect(
    requests.some((url) => /^\/api\/v1\/(documents|code-artifacts)\/\d+$/.test(url.pathname)),
  ).toBe(false)
})

test('both core types can be hidden while optional records remain visible', async ({ page }) => {
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [
            { id: 'memory_1', type: 'memory', label: 'Hidden memory', data: { id: 1 } },
            { id: 'project_7', type: 'project', label: 'Hidden project', data: { id: 7 } },
            {
              id: 'document_3',
              type: 'document',
              label: 'Visible document',
              data: { id: 3, title: 'Visible document', document_type: 'note', tags: [] },
            },
            {
              id: 'code_artifact_4',
              type: 'code_artifact',
              label: 'Visible code',
              data: { id: 4, title: 'Visible code', language: 'typescript', tags: [] },
            },
          ],
          edges: [
            {
              id: 'document_3_project_7',
              source: 'document_3',
              target: 'project_7',
              type: 'document_project',
            },
            {
              id: 'code_artifact_4_project_7',
              source: 'code_artifact_4',
              target: 'project_7',
              type: 'code_artifact_project',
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
            document_count: 1,
            code_artifact_count: 1,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 2,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?types=document,code_artifact&hide=memory,project')
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: /Visible document/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Visible code/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Hidden memory/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Hidden project/ })).toHaveCount(0)
  await expectStripReadout(page, /2 nodes/)
  await expectStripReadout(page, /0 edges?/)
  await expect(page.getByText('No visible nodes', { exact: true })).toHaveCount(0)
})

test('hiding memories keeps independently linked non-memory records', async ({ page }) => {
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [
            { id: 'memory_1', type: 'memory', label: 'Hidden memory', data: { id: 1 } },
            { id: 'project_7', type: 'project', label: 'Kept project', data: { id: 7 } },
            {
              id: 'document_3',
              type: 'document',
              label: 'Kept document',
              data: { id: 3, title: 'Kept document', document_type: 'note', tags: [] },
            },
          ],
          edges: [
            {
              id: 'memory_1_project_7',
              source: 'memory_1',
              target: 'project_7',
              type: 'memory_project',
            },
            {
              id: 'document_3_project_7',
              source: 'document_3',
              target: 'project_7',
              type: 'document_project',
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
            document_count: 1,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 2,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?types=document&hide=memory')
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: /Kept document/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Kept project/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Hidden memory/ })).toHaveCount(0)
  await expectStripReadout(page, /2 nodes/)
  await expect(page.getByText(/1 edge/)).toBeVisible()
})

test('visibility persists through reload, focus, depth, overview, refresh and history', async ({
  page,
}) => {
  const overviewRequests: URL[] = []
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      overviewRequests.push(url)
      await route.fulfill(
        json({
          nodes: [
            { id: 'memory_1', type: 'memory', label: 'Persistent memory', data: { id: 1 } },
            { id: 'project_7', type: 'project', label: 'Persistent project', data: { id: 7 } },
          ],
          edges: [],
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
            edge_count: 0,
          },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_1',
              type: 'memory',
              label: 'Persistent memory',
              depth: 0,
              data: { importance: 5 },
            },
            {
              id: 'project_7',
              type: 'project',
              label: 'Persistent project',
              depth: 1,
              data: { name: 'Persistent project' },
            },
          ],
          edges: [],
          meta: {
            center_node_id: 'memory_1',
            depth: 1,
            node_types: ['memory', 'project'],
            max_nodes: 100,
            edge_count: 0,
            truncated: false,
          },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/memories/1') {
      await route.fulfill(json({ id: 1, title: 'Persistent memory', content: 'Persistent.' }))
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?hide=project')
  await expect(page.getByText('Persistent memory')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: /Persistent project/ })).toHaveCount(0)
  await page.reload()
  await expect(page.getByText('Persistent memory')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: /Persistent project/ })).toHaveCount(0)

  await page.getByRole('button', { name: 'Persistent memory Memory', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Focus neighbourhood' })).toHaveAttribute(
    'href',
    '#/graph?node=memory_1&hide=project&browser=memories&browserId=1',
  )
  await page.getByRole('link', { name: 'Focus neighbourhood' }).click()
  await expect(page.getByRole('heading', { name: 'Graph around memory #1' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  // Hidden types now apply in focused neighbourhoods too.
  await expect(page.getByRole('button', { name: /Persistent project/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('link', { name: 'Return to graph' })).toHaveAttribute(
    'href',
    '#/graph?hide=project',
  )
  await expect(page.getByRole('link', { name: 'Depth 2' })).toHaveAttribute(
    'href',
    '#/graph?node=memory_1&depth=2&hide=project&browser=memories&browserId=1',
  )

  await page.getByRole('link', { name: 'Return to graph' }).click()
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Persistent project/ })).toHaveCount(0)
  const refreshRequest = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/graph' && url.searchParams.get('offset') === '0'
  })
  await clickStrip(page, 'Refresh overview')
  await refreshRequest
  await expect(page.getByRole('button', { name: /Persistent project/ })).toHaveCount(0)
  expect(overviewRequests.every((url) => !url.searchParams.has('hide'))).toBe(true)

  await page.getByRole('checkbox', { name: 'Memory', exact: true }).uncheck()
  await expect(page).toHaveURL(/#\/graph\?hide=memory%2Cproject$/)
  // The toggle replaced the entry; Back returns to the focused entry
  // (pushed by Focus neighbourhood), still carrying hide=project.
  await page.goBack()
  await expect(page).toHaveURL(/#\/graph\?node=memory_1&hide=project&browser=memories&browserId=1$/)
  await expect(page.getByRole('button', { name: /Persistent memory/ })).toBeVisible()
  await page.goForward()
  await expect(page).toHaveURL(/#\/graph\?hide=memory%2Cproject$/)
  await expect(page.getByText('No visible nodes', { exact: true })).toBeVisible()
})

test('canvas controls are stable and refresh issues exactly one request', async ({ page }) => {
  const graphRequests: URL[] = []
  const subgraphRequests: URL[] = []
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      graphRequests.push(url)
      await route.fulfill(
        json({
          nodes: [
            { id: 'memory_1', type: 'memory', label: 'Stable memory', data: { id: 1 } },
            { id: 'project_7', type: 'project', label: 'Stable project', data: { id: 7 } },
          ],
          edges: [],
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
            edge_count: 0,
          },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      subgraphRequests.push(url)
      await route.fulfill(
        json({
          nodes: [
            { id: 'memory_1', type: 'memory', label: 'Stable memory', depth: 0, data: { id: 1 } },
          ],
          edges: [],
          meta: {
            center_node_id: 'memory_1',
            depth: 1,
            node_types: ['memory', 'project'],
            max_nodes: 100,
            edge_count: 0,
            truncated: false,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  const sampleStable = async (buttonName: string) => {
    const boxes = await page.evaluate(async (name) => {
      const seen: string[] = []
      await new Promise<void>((resolve) => {
        let last = ''
        let frames = 0
        const tick = () => {
          const btn = [...document.querySelectorAll('button')].find(
            (b) => b.getAttribute('aria-label') === name,
          )
          if (!btn) {
            frames += 1
            if (frames < 90) requestAnimationFrame(tick)
            else resolve()
            return
          }
          const r = btn.getBoundingClientRect()
          const key = `${r.x}|${r.y}|${r.width}|${r.height}`
          if (key !== last) {
            seen.push(key)
            last = key
          }
          frames += 1
          if (frames < 90) requestAnimationFrame(tick)
          else resolve()
        }
        requestAnimationFrame(tick)
      })
      return seen
    }, buttonName)
    expect(boxes).toHaveLength(1)
  }

  await page.goto('/#/graph')
  await expect(page.locator('[data-graph-engine]')).toHaveAttribute(
    'data-graph-engine',
    'stopped',
    {
      timeout: 15_000,
    },
  )
  await sampleStable('More actions')
  const loadWave = graphRequests.length
  await page.waitForTimeout(3000)
  expect(graphRequests).toHaveLength(loadWave)
  await clickStrip(page, 'Refresh overview')
  await page.waitForTimeout(1200)
  expect(graphRequests).toHaveLength(loadWave + 1) // refresh is one walk; the probe is amortised

  await page.goto('/#/graph?node=memory_1')
  await expect(page.locator('[data-graph-engine]')).toHaveAttribute(
    'data-graph-engine',
    'stopped',
    {
      timeout: 15_000,
    },
  )
  await sampleStable('More actions')
  const subgraphBefore = subgraphRequests.length
  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('button', { name: 'Refresh graph' }).click()
  await page.waitForTimeout(1200)
  expect(subgraphRequests.length).toBe(subgraphBefore + 1)
  expect(graphRequests.length).toBe(loadWave + 1)
})

test('visibility toggles do not restart a gated later page', async ({ page }) => {
  let releaseSecond: (() => void) | undefined
  const secondGate = new Promise<void>((resolve) => {
    releaseSecond = resolve
  })
  const offsets: number[] = []
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      const offset = Number(url.searchParams.get('offset') ?? 0)
      offsets.push(offset)
      if (offset === 1) await secondGate
      await route.fulfill(
        json({
          nodes: [
            {
              id: `memory_${offset + 1}`,
              type: 'memory',
              label: `Gated memory ${offset + 1}`,
              data: { id: offset + 1 },
            },
            { id: 'project_7', type: 'project', label: 'Gated project', data: { id: 7 } },
          ],
          edges: [],
          meta: {
            memory_count: 1,
            total_memory_count: 2,
            offset,
            limit: 1,
            has_more: offset === 0,
            entity_count: 0,
            project_count: 1,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  const secondPageRequest = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/graph' && url.searchParams.get('offset') === '1'
  })
  await page.goto('/#/graph')
  await expect(page.locator('[aria-busy="true"]').first()).toBeVisible()
  await secondPageRequest
  await expect.poll(() => offsets).toEqual([0, 0, 1]) // compact probe, then pages 0 and 1
  await page.getByRole('checkbox', { name: 'Memory', exact: true }).uncheck()
  await expect(page).toHaveURL(/#\/graph\?hide=memory$/)
  await expect(page.locator('[aria-busy="true"]').first()).toBeVisible()
  expect(offsets).toEqual([0, 0, 1])
  expect(offsets.filter((offset) => offset === 0)).toHaveLength(2)

  releaseSecond?.()
  await expectStripReadout(page, /1 nodes/, { timeout: 15_000 })
  await expectStripReadout(page, /0 edges?/)
  await expect(page.getByRole('button', { name: /Gated project/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Gated memory/ })).toHaveCount(0)
  expect(offsets).toEqual([0, 0, 1])
})

test('hide only accepts the two core node types', async ({ page }) => {
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [
            { id: 'memory_1', type: 'memory', label: 'Core memory', data: { id: 1 } },
            { id: 'project_7', type: 'project', label: 'Core project', data: { id: 7 } },
          ],
          edges: [],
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
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?hide=entity,file')
  await expect(page.getByRole('button', { name: /Core memory/ })).toBeVisible({
    timeout: 15_000,
  })
  await expect(page.getByRole('button', { name: /Core project/ })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Memory', exact: true })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Project', exact: true })).toBeChecked()
  await page.getByRole('checkbox', { name: 'Memory', exact: true }).uncheck()
  await expect(page).toHaveURL(/#\/graph\?hide=memory$/)
})

test('visibility survives project and optional-type changes', async ({ page }) => {
  const requests: URL[] = []
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [
            { id: 'memory_1', type: 'memory', label: 'Change memory', data: { id: 1 } },
            { id: 'project_7', type: 'project', label: 'Change project', data: { id: 7 } },
            {
              id: 'document_3',
              type: 'document',
              label: 'Change document',
              data: { id: 3, title: 'Change document', document_type: 'note', tags: [] },
            },
          ],
          edges: [
            {
              id: 'document_3_project_7',
              source: 'document_3',
              target: 'project_7',
              type: 'document_project',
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
            document_count: 1,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 1,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?hide=memory')
  await expect(page.getByRole('button', { name: /Change project/ })).toBeVisible({
    timeout: 15_000,
  })
  await expect(page.getByRole('button', { name: /Change memory/ })).toHaveCount(0)

  const projectRequest = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/graph' && url.searchParams.get('project_id') === '7'
  })
  await page.goto('/#/graph?hide=memory&project=7&types=memory,project,document')
  await projectRequest
  const projectHash = new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? '')
  expect(projectHash.get('project')).toBe('7')
  expect(projectHash.get('hide')).toBe('memory')
  await expect(page.getByRole('button', { name: /Change document/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Change memory/ })).toHaveCount(0)

  // Type toggles filter the cached corpus locally: no new walk.
  const graphCount = () => requests.filter((url) => url.pathname === '/api/v1/graph').length
  const beforeToggle = graphCount()
  await page.getByRole('checkbox', { name: 'Include Document', exact: true }).uncheck()
  await expect(page.getByRole('button', { name: /Change document/ })).toHaveCount(0)
  await page.getByRole('checkbox', { name: 'Include Document', exact: true }).check()
  await expect(page.getByRole('button', { name: /Change document/ })).toBeVisible()
  await page.waitForTimeout(300)
  expect(graphCount()).toBe(beforeToggle)
  await expect(page.getByRole('button', { name: /Change memory/ })).toHaveCount(0)
})

test('opens a selected memory graph, shows a real canvas and node details', async ({ page }) => {
  const requests: { url: string; method: string }[] = []
  page.on('request', (request) => {
    requests.push({ url: request.url(), method: request.method() })
  })

  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/projects') {
      await route.fulfill(json({ projects: [{ id: 7, name: 'Synthetic project' }], total: 1 }))
      return
    }
    if (url.pathname === '/api/v1/memories/101') {
      await route.fulfill(json(memory))
      return
    }
    if (url.pathname === '/api/v1/memories') {
      await route.fulfill(json({ memories: [memory], total: 1, limit: 20, offset: 0 }))
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      await route.fulfill(json(subgraph))
      return
    }
    if (url.pathname === '/api/v1/entities/9') {
      await route.fulfill(
        json({
          id: 9,
          name: 'Synthetic entity',
          entity_type: 'System',
          notes: 'Synthetic entity notes.',
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/projects/7') {
      await route.fulfill(
        json({
          id: 7,
          name: 'Synthetic project',
          description: 'Synthetic project detail.',
          status: 'active',
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/memories')
  await page.getByRole('link', { name: 'Synthetic graph memory' }).click()
  await expect(page.getByRole('heading', { name: 'Synthetic graph memory' })).toBeVisible()
  await page.getByRole('link', { name: 'Focus neighbourhood' }).click()

  await expect(page).toHaveURL(/#\/graph\?node=memory_101/)
  await expect(page.locator('canvas')).toBeVisible()
  await expect(page.getByRole('button', { name: /Synthetic project/ })).toBeVisible()
  await expect(
    page.getByText(/1 edge hidden because an endpoint is outside this view/),
  ).toBeVisible()

  await page.getByRole('button', { name: /Synthetic project/ }).click()
  await expect(page.getByText('Project detail', { exact: true })).toBeVisible()
  await expect(page.getByText('Synthetic project detail.')).toBeVisible()

  await page.getByRole('button', { name: /Synthetic entity/ }).click()
  await expect(page.getByText('Entity detail', { exact: true })).toBeVisible()
  await expect(page.getByText('Synthetic entity notes.')).toBeVisible()

  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('link', { name: 'Depth 2' }).click()
  await expect(page).toHaveURL(/depth=2/)
  await expect(page.locator('canvas')).toBeVisible()

  const graphRequests = requests.filter((request) => request.url.includes('/api/v1/graph/subgraph'))
  // Picking the entity while focussed moved the focus to it.
  expect(graphRequests.at(-1)?.url).toContain('node_id=entity_9')
  expect(graphRequests.at(-1)?.url).toContain('depth=2')
  expect(graphRequests.at(-1)?.url).toContain('max_nodes=100')
  expect(graphRequests.at(-1)?.url).not.toContain('node_types=')
  expect(requests.every((request) => request.method === 'GET')).toBe(true)
})

test('empty graph overview does not request a focused graph or node detail', async ({ page }) => {
  const requests: URL[] = []
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      await route.fulfill(
        json({
          nodes: [],
          edges: [],
          meta: {
            memory_count: 0,
            total_memory_count: 0,
            offset: 0,
            limit: 100,
            has_more: false,
            entity_count: 0,
            project_count: 0,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 0,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph')
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.getByText('No graph records', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Back to memories' })).toHaveCount(0)
  expect(requests.some((url) => url.pathname === '/api/v1/graph/subgraph')).toBe(false)
  // The dock's browse list does load the memories collection; what an empty
  // overview must not do is request node detail for records it cannot show.
  expect(requests.some((url) => url.pathname.startsWith('/api/v1/memories/'))).toBe(false)
})

test('marks a truncated graph and filters dangling edges', async ({ page }) => {
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/memories/101') {
      await route.fulfill(json(memory))
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      await route.fulfill(
        json({
          ...subgraph,
          meta: { ...subgraph.meta, truncated: true },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?memory=101')
  await expect(page.locator('canvas')).toBeVisible()
  await expect(page.getByText(/truncated at the node limit/)).toBeVisible()
  await expect(
    page.getByText(/1 edge hidden because an endpoint is outside this view/),
  ).toBeVisible()
})

test('stops a pending graph request when the screen is left', async ({ page }) => {
  let releaseGraph: (() => void) | undefined
  const graphGate = new Promise<void>((resolve) => {
    releaseGraph = resolve
  })

  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/memories/101') {
      await route.fulfill(json(memory))
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      await graphGate
      await route.fulfill(json(subgraph)).catch(() => undefined)
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?memory=101')
  await expect(page.getByRole('heading', { name: 'Graph around memory #101' })).toBeVisible()
  // Leaving the canvas for a non-graph destination aborts the pending
  // request: the plans board mounts standalone and no canvas remains.
  await page.goto('/#/plans')
  releaseGraph?.()
  await page.waitForTimeout(400)

  await expect(page.locator('canvas')).toHaveCount(0)
  await expect(page.getByText('Could not load graph')).toHaveCount(0)
})

test('renders hover tooltip labels as literal text, not HTML', async ({ page }) => {
  const title = '<b data-tooltip-probe="literal">Synthetic literal title</b>'
  const singleMemory = {
    ...memory,
    id: 99001,
    title,
    content: 'Synthetic content only.',
  }

  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/memories/99001') {
      await route.fulfill(json(singleMemory))
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_99001',
              type: 'memory',
              label: title,
              depth: 0,
              data: { importance: 5 },
            },
          ],
          edges: [],
          meta: {
            center_node_id: 'memory_99001',
            depth: 1,
            node_types: ['memory'],
            max_nodes: 100,
            edge_count: 0,
            truncated: false,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?memory=99001')
  await expect(page.locator('canvas')).toBeVisible()
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await page.waitForTimeout(800)

  const box = await page.locator('canvas').boundingBox()
  if (!box) throw new Error('Canvas has no box')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)

  const tooltip = page.locator('.float-tooltip-kap')
  await expect(tooltip).toBeVisible()
  await expect(tooltip).toHaveText(`${title} · memory`)
  await expect(tooltip.locator('b[data-tooltip-probe="literal"]')).toHaveCount(0)
})

test('spreads the initial graph layout instead of stacking nodes at the centre', async ({
  page,
}) => {
  const nodeCount = 6
  const graphNodes = Array.from({ length: nodeCount }, (_, index) => ({
    id: `memory_${98000 + index}`,
    type: 'memory',
    label: `Synthetic spread node ${index}`,
    depth: index === 0 ? 0 : 1,
    data: { importance: 5 },
  }))
  const graphEdges = graphNodes.slice(1).map((node, index) => ({
    id: `spread-edge-${index}`,
    source: 'memory_98000',
    target: node.id,
    type: 'memory_link',
    data: null,
  }))

  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/memories/98000') {
      await route.fulfill(json(memory))
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      await route.fulfill(
        json({
          nodes: graphNodes,
          edges: graphEdges,
          meta: {
            center_node_id: 'memory_98000',
            depth: 1,
            node_types: ['memory'],
            max_nodes: 100,
            edge_count: graphEdges.length,
            truncated: false,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?memory=98000')
  await expect(page.locator('canvas')).toBeVisible()
  // Arrival is async (subgraph fetch, then seeded paint, then worker
  // refinement): poll the ink bounds instead of sampling once.
  await expect
    .poll(async () => (await measureInkBounds(page)).width, { timeout: 15_000 })
    .toBeGreaterThan(90)
  await expect
    .poll(async () => (await measureInkBounds(page)).height, { timeout: 15_000 })
    .toBeGreaterThan(120)
  const bounds = await measureInkBounds(page)

  // The canvas now shares the window with the affixed bar, the status
  // strip and any open columns, so the spread is measured against the
  // smaller surface; stacked-at-centre ink would still be only a
  // node-width (~20px) across, far below these bounds (and the taller
  // canvas takes longer to settle, hence the longer centroid-stability
  // windows above).
  expect(bounds.width).toBeGreaterThan(90)
  expect(bounds.height).toBeGreaterThan(120)
})

test('preserves the camera when a node is dragged after zooming', async ({ page }) => {
  const original = memory
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/memories/101') {
      await route.fulfill(json(original))
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_101',
              type: 'memory',
              label: 'Synthetic camera node',
              depth: 0,
              data: { importance: 5 },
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
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?memory=101')
  const canvas = page.locator('canvas')
  await expect(canvas).toBeVisible()
  await page.waitForTimeout(1500)
  const initial = await measureInkBounds(page)

  const box = await canvas.boundingBox()
  if (!box) throw new Error('Canvas has no box')
  const centerX = box.x + box.width / 2
  const centerY = box.y + box.height / 2

  await page.mouse.move(centerX, centerY)
  await page.mouse.wheel(0, -1000)
  await expect
    .poll(async () => (await measureInkBounds(page)).width, { timeout: 10_000 })
    .toBeGreaterThan(initial.width * 1.25)

  await page.mouse.move(centerX, centerY)
  await page.mouse.down()
  await page.mouse.move(centerX + 100, centerY, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(2600)
  const afterDrag = await measureInkBounds(page)

  expect(afterDrag.width).toBeGreaterThan(initial.width * 1.25)
})

test('shows real plan goal/context and task state/description fields', async ({ page }) => {
  const nodes = [
    {
      id: 'memory_101',
      type: 'memory',
      label: 'Synthetic planning memory',
      depth: 0,
      data: { importance: 5 },
    },
    {
      id: 'project_7',
      type: 'project',
      label: 'Synthetic planning project',
      depth: 1,
      data: { name: 'Synthetic planning project', status: 'active' },
    },
    {
      id: 'plan_55',
      type: 'plan',
      label: 'Synthetic plan',
      depth: 1,
      data: { title: 'Synthetic plan', status: 'active' },
    },
    {
      id: 'task_66',
      type: 'task',
      label: 'Synthetic task',
      depth: 2,
      data: { title: 'Synthetic task', state: 'doing' },
    },
  ]
  const edges = [
    {
      id: 'memory-project',
      source: 'memory_101',
      target: 'project_7',
      type: 'memory_project',
      data: null,
    },
    {
      id: 'plan-project',
      source: 'plan_55',
      target: 'project_7',
      type: 'plan_project',
      data: null,
    },
    {
      id: 'plan-task',
      source: 'plan_55',
      target: 'task_66',
      type: 'plan_task',
      data: null,
    },
  ]

  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/memories/101') {
      await route.fulfill(json(memory))
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      await route.fulfill(
        json({
          nodes,
          edges,
          meta: {
            center_node_id: 'memory_101',
            depth: 2,
            node_types: ['memory', 'project', 'plan', 'task'],
            max_nodes: 100,
            edge_count: edges.length,
            truncated: false,
          },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/plans/55') {
      await route.fulfill(
        json({
          id: 55,
          title: 'Synthetic plan',
          project_id: 7,
          goal: 'Synthetic plan goal.',
          context: 'Synthetic plan context.',
          status: 'active',
          external_ref: null,
          task_count: 1,
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/tasks/66') {
      await route.fulfill(
        json({
          id: 66,
          plan_id: 55,
          title: 'Synthetic task',
          description: 'Synthetic task description.',
          state: 'doing',
          priority: 'P1',
          assigned_agent: null,
          version: 2,
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?node=memory_101&depth=2')
  await expect(page.locator('canvas')).toBeVisible()
  await page.getByRole('button', { name: 'Synthetic plan Plan · d1' }).click()
  await expect(page.getByText('Plan detail', { exact: true })).toBeVisible()
  await expect(page.getByText('Synthetic plan goal.')).toBeVisible()
  await page.getByText('Plan context and metadata').click()
  await expect(page.getByText('Synthetic plan context.')).toBeVisible()

  await page.getByRole('button', { name: 'Synthetic task Task · d2' }).click()
  await expect(page.getByText('Task detail', { exact: true })).toBeVisible()
  await expect(page.getByText('Synthetic task description.')).toBeVisible()
  await expect(page.getByText('doing', { exact: true })).toBeVisible()
})

test('selects a visible canvas node by clicking it', async ({ page }) => {
  const center = {
    ...memory,
    id: 1301,
    title: 'Synthetic canvas center',
    content: 'Center detail.',
  }
  const entity = {
    id: 9,
    name: 'Synthetic canvas entity',
    entity_type: 'System',
    notes: 'Synthetic entity detail.',
  }

  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/memories/1301') {
      await route.fulfill(json(center))
      return
    }
    if (url.pathname === '/api/v1/entities/9') {
      await route.fulfill(json(entity))
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_1301',
              type: 'memory',
              label: center.title,
              depth: 0,
              data: { importance: 5 },
            },
            {
              id: 'entity_9',
              type: 'entity',
              label: entity.name,
              depth: 1,
              data: { name: entity.name, entity_type: entity.entity_type },
            },
          ],
          edges: [
            {
              id: 'canvas-edge',
              source: 'memory_1301',
              target: 'entity_9',
              type: 'entity_memory',
              data: null,
            },
          ],
          meta: {
            center_node_id: 'memory_1301',
            depth: 1,
            node_types: ['memory', 'entity'],
            max_nodes: 100,
            edge_count: 1,
            truncated: false,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  const canvas = page.locator('canvas')
  const graphContainer = page.locator('[data-graph-engine]')
  await page.goto('/#/graph?memory=1301')
  await expect(canvas).toBeVisible({ timeout: 15_000 })
  await expect(graphContainer).toHaveAttribute('data-graph-engine', 'stopped', {
    timeout: 15_000,
  })
  const target = await findStableCopperCentroid(page)
  const box = await canvas.boundingBox()
  if (!box || !target) throw new Error('Canvas entity node not found')

  const clickX = box.x + (target.x * box.width) / target.width
  const clickY = box.y + (target.y * box.height) / target.height
  await page.mouse.move(clickX, clickY)
  await page.waitForTimeout(120)
  await page.mouse.down()
  await page.mouse.up()

  await expect(page.getByRole('heading', { name: 'Synthetic canvas entity' })).toBeVisible()
  await expect(page.getByText('Synthetic entity detail.')).toBeVisible()
})

test('shows a graph API failure and retries successfully', async ({ page }) => {
  let attempts = 0
  let failGraph = true
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/memories/101') {
      await route.fulfill(json(memory))
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      attempts += 1
      if (failGraph) {
        await route.fulfill(json({ error: 'Synthetic graph failure' }, 500))
        return
      }
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_101',
              type: 'memory',
              label: 'Synthetic graph retry',
              depth: 0,
              data: { importance: 5 },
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
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?memory=101')
  await expect(page.getByRole('alert')).toContainText('Could not load graph')
  failGraph = false
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.locator('canvas')).toBeVisible()
  expect(attempts).toBeGreaterThanOrEqual(2)
})

test('ignores a late node-detail response for an earlier selection', async ({ page }) => {
  let releaseCenter: (() => void) | undefined
  const centerGate = new Promise<void>((resolve) => {
    releaseCenter = resolve
  })
  const center = {
    ...memory,
    id: 1401,
    title: 'Synthetic late center',
    content: 'Late center content.',
  }
  const neighbour = {
    ...memory,
    id: 1402,
    title: 'Synthetic late neighbour',
    content: 'Late neighbour content.',
  }

  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/memories/1401') {
      await centerGate
      await route.fulfill(json(center)).catch(() => undefined)
      return
    }
    if (url.pathname === '/api/v1/memories/1402') {
      await route.fulfill(json(neighbour))
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_1401',
              type: 'memory',
              label: center.title,
              depth: 0,
              data: { importance: 5 },
            },
            {
              id: 'memory_1402',
              type: 'memory',
              label: neighbour.title,
              depth: 1,
              data: { importance: 5 },
            },
          ],
          edges: [],
          meta: {
            center_node_id: 'memory_1401',
            depth: 1,
            node_types: ['memory'],
            max_nodes: 100,
            edge_count: 0,
            truncated: false,
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?memory=1401')
  await expect(page.locator('canvas')).toBeVisible()
  await page.getByRole('button', { name: 'Synthetic late neighbour Memory · d1' }).click()
  await expect(page.getByRole('heading', { name: 'Synthetic late neighbour' })).toBeVisible()

  releaseCenter?.()
  await page.waitForTimeout(400)

  await expect(page.getByRole('heading', { name: 'Synthetic late neighbour' })).toBeVisible()
  await expect(page.getByText('Late center content.')).toHaveCount(0)
})

test('paints despite cross-page edges to later pages with zero page errors', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(String(error).slice(0, 200)))
  const total = 250
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      const offset = Number(url.searchParams.get('offset') ?? 0)
      const limit = Number(url.searchParams.get('limit') ?? 100)
      // Slow later pages so transient cross-page dangling edges are
      // live while the walker is mid-flight, as on the real server.
      if (offset > 0) await new Promise((resolve) => setTimeout(resolve, 250))
      const nodes: unknown[] = []
      const edges: unknown[] = []
      for (let i = offset; i < Math.min(offset + limit, total); i++) {
        nodes.push({
          id: `memory_${i + 1}`,
          type: 'memory',
          label: `Memory ${i + 1}`,
          data: { id: i + 1, importance: 5, project_id: 1 },
        })
        edges.push({
          id: `memory_${i + 1}_project_1`,
          source: `memory_${i + 1}`,
          target: 'project_1',
          type: 'memory_project',
        })
        if (i % 4 === 0) {
          edges.push({
            id: `memory_${i + 1}_memory_${i + 201}`,
            source: `memory_${i + 1}`,
            target: `memory_${i + 201}`,
            type: 'memory_link',
          })
        }
      }
      if (offset === 0) {
        nodes.push({
          id: 'project_1',
          type: 'project',
          label: 'Hub project',
          data: { id: 1, name: 'Hub project' },
        })
      }
      await route.fulfill(
        json({
          nodes,
          edges,
          meta: {
            memory_count: Math.min(limit, total - offset),
            total_memory_count: total,
            offset,
            limit,
            has_more: offset + limit < total,
            entity_count: 0,
            project_count: 1,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: total + 63,
          },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/projects') {
      const limit = Number(url.searchParams.get('limit') ?? 100)
      await route.fulfill(
        json({
          projects: [{ id: 1, name: 'Hub project', status: 'active', memory_count: total }],
          total: 1,
          limit,
          offset: 0,
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/projects/1') {
      await route.fulfill(
        json({
          id: 1,
          name: 'Hub project',
          description: 'd',
          status: 'active',
          memory_count: total,
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph')
  await expectStripReadout(page, /251 nodes/, { timeout: 30_000 })
  await page.waitForTimeout(1500)
  expect(pageErrors).toEqual([])
  const ink = await measureInkBox(page)
  expect(ink.width).toBeGreaterThan(90)
})

test('graph overview sends the obsolete parameter and only mode drops isolated projects', async ({
  page,
}) => {
  const graphParams: URLSearchParams[] = []
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/.well-known') {
      await route.fulfill(
        json({
          schema_version: 1,
          capabilities: { planning: true, skills: true, files: true, activity_stream: false },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/graph') {
      graphParams.push(url.searchParams)
      const mode = url.searchParams.get('obsolete')
      // The stub behaves like a server that honours the parameter.
      const allNodes = [
        {
          id: 'memory_101',
          type: 'memory',
          label: 'Current overview memory',
          data: { id: 101, importance: 5, is_obsolete: false },
        },
        {
          id: 'memory_102',
          type: 'memory',
          label: 'Obsolete overview memory',
          data: { id: 102, importance: 5, is_obsolete: true },
        },
        {
          id: 'project_7',
          type: 'project',
          label: 'Neighbour overview project',
          data: { id: 7 },
        },
        {
          id: 'project_8',
          type: 'project',
          label: 'Isolated overview project',
          data: { id: 8 },
        },
      ]
      // The UI `only` mode travels as the server wire value
      // `obsolete` (the server accepts active/all/obsolete).
      const nodes =
        mode === 'obsolete'
          ? allNodes.filter((node) => node.id !== 'memory_101')
          : mode === 'all'
            ? allNodes
            : allNodes.filter((node) => node.id !== 'memory_102')
      const memoryCount = nodes.filter((node) => node.type === 'memory').length
      await route.fulfill(
        json({
          nodes,
          edges: [
            {
              id: 'memory_102_project_7',
              source: 'memory_102',
              target: 'project_7',
              type: 'memory_project',
            },
          ],
          meta: {
            memory_count: memoryCount,
            total_memory_count: memoryCount,
            offset: Number(url.searchParams.get('offset') ?? 0),
            limit: Number(url.searchParams.get('limit') ?? 100),
            has_more: false,
            entity_count: 0,
            project_count: 2,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 1,
            ...(url.searchParams.get('projection') === 'compact'
              ? {
                  projection: 'compact',
                  sampled: false,
                  truncated: false,
                  max_nodes: 100,
                  nodes_total: nodes.length,
                  edges_total: 1,
                }
              : {}),
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?graphObsolete=only')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: /Obsolete overview memory/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Neighbour overview project/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Isolated overview project/ })).toHaveCount(0)
  expect(graphParams.length).toBeGreaterThan(0)
  for (const params of graphParams) {
    expect(params.get('obsolete')).toBe('obsolete')
    expect(params.get('projection')).toBe('compact')
  }
  expect(page.url()).toContain('graphObsolete=only')
  // The obsolete control is in the top bar, not in In this view.
  // At the default test width the top bar is collapsed, so the
  // control rides in the More menu there.
  const obsoleteSelect = page.getByLabel('Graph obsolete filter')
  if (!(await obsoleteSelect.isVisible().catch(() => false))) {
    await page.getByRole('button', { name: 'More actions' }).click()
  }
  await expect(obsoleteSelect).toHaveValue('only')
  const inView = page.getByRole('region', { name: 'In this view' })
  await expect(inView.getByLabel('Graph obsolete filter')).toHaveCount(0)
})

test('focused top bar does not clip at 1024, 1440, 2050 or 2100 widths', async ({ page }) => {
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/.well-known') {
      await route.fulfill(
        json({
          schema_version: 1,
          capabilities: { planning: true, skills: true, files: true, activity_stream: false },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_101',
              type: 'memory',
              label: 'Topbar centre memory',
              depth: 0,
              data: { id: 101, importance: 5 },
            },
            {
              id: 'memory_102',
              type: 'memory',
              label: 'Topbar neighbour memory',
              depth: 1,
              data: { id: 102, importance: 5 },
            },
          ],
          edges: [
            {
              id: 'memory_101_memory_102',
              source: 'memory_101',
              target: 'memory_102',
              type: 'memory_link',
              data: null,
            },
          ],
          meta: { center_node_id: 'memory_101', depth: 1, truncated: false, node_types: [] },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/memories/101') {
      await route.fulfill(
        json({
          id: 101,
          title: 'Topbar centre memory',
          content: 'Synthetic.',
          importance: 5,
          keywords: [],
          tags: [],
          project_ids: [],
          linked_memory_ids: [102],
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  for (const width of [1024, 1440, 2050, 2100]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/#/graph?node=memory_101&depth=1&budget=250')
    await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
    // Closing the detail surfaces the show-detail pill in the top
    // bar: the widest focused row state.
    const closeDetail = page.getByRole('button', { name: 'Close detail' })
    if (await closeDetail.isVisible().catch(() => false)) await closeDetail.click()
    await page.waitForTimeout(400)
    const metrics = await page.evaluate(() => {
      const section = document.querySelector('[aria-label="Graph canvas"]')
      const sectionRect = section?.getBoundingClientRect()
      const controls = section
        ? [...section.querySelectorAll('button, a, input, select')]
            .map((element) => {
              const rect = element.getBoundingClientRect()
              const name =
                element.getAttribute('aria-label') ??
                element.textContent?.trim().slice(0, 32) ??
                element.tagName
              return {
                name,
                top: rect.top,
                bottom: rect.bottom,
                left: rect.left,
                right: rect.right,
                width: rect.width,
              }
            })
            .filter(
              (control) =>
                control.width > 0 &&
                sectionRect !== undefined &&
                control.top >= sectionRect.top &&
                control.top < sectionRect.top + 60,
            )
        : []
      const clipped = controls
        .filter(
          (control) =>
            sectionRect !== undefined &&
            (control.right > sectionRect.right + 1 || control.left < sectionRect.left - 1),
        )
        .map((control) => control.name)
      return {
        docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        clipped,
        hasDepthInline: controls.some((control) => control.name === 'Depth 1'),
        hasMore: controls.some((control) => control.name === 'More actions'),
        sectionRight: sectionRect ? Math.round(sectionRect.right) : -1,
      }
    })
    expect(metrics.docOverflow, `width ${width}`).toBeLessThanOrEqual(1)
    expect(metrics.clipped, `width ${width}: ${metrics.clipped.join(', ')}`).toEqual([])
    expect(metrics.hasDepthInline || metrics.hasMore, `width ${width}`).toBe(true)
    if (width === 2100) expect(metrics.hasDepthInline).toBe(true)
  }
})

test('top-bar panel toggles are icon-only and top-bar controls are opaque', async ({ page }) => {
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      const compact = url.searchParams.get('projection') === 'compact'
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_101',
              type: 'memory',
              label: 'Opaque topbar memory',
              data: { id: 101, importance: 5 },
            },
            { id: 'project_7', type: 'project', label: 'Opaque topbar project', data: { id: 7 } },
          ],
          edges: [
            {
              id: 'memory_101_project_7',
              source: 'memory_101',
              target: 'project_7',
              type: 'memory_project',
            },
          ],
          meta: {
            memory_count: 1,
            total_memory_count: 1,
            offset: Number(url.searchParams.get('offset') ?? 0),
            limit: Number(url.searchParams.get('limit') ?? 100),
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
            ...(compact
              ? {
                  projection: 'compact',
                  sampled: false,
                  truncated: false,
                  max_nodes: 100,
                  nodes_total: 2,
                  edges_total: 1,
                }
              : {}),
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  const backgroundAlpha = (locator: ReturnType<typeof page.getByLabel>) =>
    locator.evaluate((element) => {
      const color = getComputedStyle(element).backgroundColor
      const match = /rgba?\(([^)]+)\)/.exec(color)
      if (!match?.[1]) return -1
      const parts = match[1].split(',').map((part) => Number.parseFloat(part))
      return parts.length < 4 ? 1 : (parts[3] ?? -1)
    })
  const obsoleteLabelHeight = (locator: ReturnType<typeof page.getByLabel>) =>
    locator.evaluate((element) => {
      const label = (element as HTMLSelectElement).labels?.[0]
      return label ? label.getBoundingClientRect().height : -1
    })

  // Inline row at a wide viewport.
  await page.setViewportSize({ width: 2100, height: 1000 })
  await page.goto('/#/graph')
  await expect(page.getByRole('button', { name: /Opaque topbar memory/ })).toBeVisible()
  for (const name of ['Toggle activity stream panel', 'Toggle in this view panel'] as const) {
    const toggle = page.getByRole('button', { name })
    await expect(toggle).toBeVisible()
    expect((await toggle.textContent())?.trim()).toBe('')
    expect(await toggle.getAttribute('title')).toBeTruthy()
    expect(await backgroundAlpha(toggle)).toBe(1)
  }
  const inlineObsolete = page.getByLabel('Graph obsolete filter')
  await expect(inlineObsolete).toBeVisible()
  expect(await obsoleteLabelHeight(inlineObsolete)).toBeGreaterThan(0)
  expect(await backgroundAlpha(inlineObsolete)).toBe(1)
  expect(await backgroundAlpha(page.getByLabel('Node budget'))).toBe(1)
  expect(await backgroundAlpha(page.getByLabel('Load mode'))).toBe(1)
  // Top-right canvas icon buttons keep their previous size
  // (14px icon + 8px horizontal padding = 30px wide, 22px tall),
  // for the pre-existing actions and the panel toggles alike.
  for (const name of [
    'Toggle activity stream panel',
    'Toggle in this view panel',
    'Reset layout',
    'Re-frame graph',
  ] as const) {
    const box = await page.getByRole('button', { name }).boundingBox()
    expect(box?.width ?? 0, name).toBeCloseTo(30, 0)
    expect(box?.height ?? 0, name).toBeCloseTo(22, 0)
  }
  // Obsolete and Load labels match the Budget/Depth label style:
  // 10px uppercase tracked text.
  const labelStyleFor = (locator: ReturnType<typeof page.getByLabel>) =>
    locator.evaluate((element) => {
      const label = (element as HTMLSelectElement).labels?.[0]
      if (!label) return null
      const style = getComputedStyle(label)
      return {
        fontSize: style.fontSize,
        textTransform: style.textTransform,
        letterSpacing: style.letterSpacing,
      }
    })
  const budgetStyle = await labelStyleFor(page.getByLabel('Node budget'))
  for (const locator of [inlineObsolete, page.getByLabel('Load mode')]) {
    const style = await labelStyleFor(locator)
    expect(style?.fontSize).toBe(budgetStyle?.fontSize)
    expect(style?.textTransform).toBe('uppercase')
    expect(style?.letterSpacing).toBe('1px')
  }
  // Conformance: one shared height for every top-bar input and
  // combobox, combobox widths fitted to their widest option, the
  // Budget label in the same ink as the other labels, no
  // Apply/Unlimited buttons, and the Unlimited placeholder.
  const inlineHeights = await Promise.all(
    [page.getByLabel('Node budget'), inlineObsolete, page.getByLabel('Load mode')].map((locator) =>
      locator.evaluate((element) => element.getBoundingClientRect().height),
    ),
  )
  expect(inlineHeights[0]).toBe(inlineHeights[1])
  expect(inlineHeights[0]).toBe(inlineHeights[2])
  const widestOptionFit = async (locator: ReturnType<typeof page.getByLabel>, options: string[]) =>
    locator.evaluate((element, texts) => {
      const select = element as HTMLSelectElement
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d')
      if (!context) return null
      const style = getComputedStyle(select)
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      const widest = Math.max(...texts.map((text) => context.measureText(text).width))
      return { box: select.getBoundingClientRect().width, widest }
    }, options)
  const obsoleteFit = await widestOptionFit(inlineObsolete, [
    'Not obsolete',
    'All',
    'Obsolete only',
  ])
  expect(obsoleteFit).not.toBeNull()
  expect(obsoleteFit?.box ?? 0).toBeGreaterThanOrEqual((obsoleteFit?.widest ?? 0) + 12)
  expect(obsoleteFit?.box ?? 0).toBeLessThanOrEqual((obsoleteFit?.widest ?? 0) + 44)
  const loadFit = await widestOptionFit(page.getByLabel('Load mode'), [
    'Compact projection',
    'Sequential pages',
    'Parallel pages',
  ])
  expect(loadFit?.box ?? 0).toBeLessThanOrEqual((loadFit?.widest ?? 0) + 44)
  // The Load combobox is wider than Obsolete because its widest
  // option is wider; neither carries a fixed width.
  expect(loadFit?.box ?? 0).toBeGreaterThan(obsoleteFit?.box ?? 0)
  const labelColorFor = (locator: ReturnType<typeof page.getByLabel>) =>
    locator.evaluate((element) => {
      const label = (element as HTMLSelectElement).labels?.[0]
      return label ? getComputedStyle(label).color : null
    })
  const budgetColor = await labelColorFor(page.getByLabel('Node budget'))
  expect(await labelColorFor(inlineObsolete)).toBe(budgetColor)
  expect(await labelColorFor(page.getByLabel('Load mode'))).toBe(budgetColor)
  await expect(page.getByRole('button', { name: 'Apply' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Unlimited' })).toHaveCount(0)
  await expect(page.getByLabel('Node budget')).toHaveAttribute('placeholder', 'Unlimited')
  // Cross-page sits after the Load group on the overview row.
  const loadBox = await page.getByLabel('Load mode').boundingBox()
  const crossBox = await page.getByRole('checkbox', { name: 'Cross-page links' }).boundingBox()
  expect(crossBox?.x ?? 0).toBeGreaterThan(loadBox?.x ?? 0)
  // Batch joins the shared label style in parallel mode.
  await page.getByLabel('Load mode').selectOption('parallel')
  await expect(page.getByLabel('Parallel batch size')).toBeVisible({ timeout: 15_000 })
  const batchStyle = await labelStyleFor(page.getByLabel('Parallel batch size'))
  expect(batchStyle?.fontSize).toBe(budgetStyle?.fontSize)
  expect(batchStyle?.textTransform).toBe('uppercase')
  expect(batchStyle?.letterSpacing).toBe('1px')
  // The Planning capability dot uses the graph node colour for plans.
  const planningDot = await page.evaluate(() => {
    const row = [...document.querySelectorAll('li')].find((li) =>
      li.textContent?.includes('Planning'),
    )
    const dot = row?.querySelector('span')
    if (!dot) return null
    const hex = getComputedStyle(document.documentElement).getPropertyValue('--node-plan').trim()
    const rgb = /^#([0-9a-f]{6})$/i.exec(hex)
    const expected = rgb?.[1]
      ? [
          Number.parseInt(rgb[1].slice(0, 2), 16),
          Number.parseInt(rgb[1].slice(2, 4), 16),
          Number.parseInt(rgb[1].slice(4, 6), 16),
        ]
      : null
    return { actual: getComputedStyle(dot).backgroundColor, expected }
  })
  expect(planningDot?.expected).not.toBeNull()
  expect(planningDot?.actual).toBe(
    `rgb(${planningDot?.expected?.[0]}, ${planningDot?.expected?.[1]}, ${planningDot?.expected?.[2]})`,
  )

  // Collapsed row at 1024: the same controls ride in the More menu,
  // still with a visible label and opaque faces. At sheet widths
  // the status column overlays the strip's right edge, so close
  // In this view first (its own close affordance).
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.waitForTimeout(500)
  const closeInView = page.getByRole('button', { name: 'Close In this view panel' })
  if (await closeInView.isVisible().catch(() => false)) {
    await closeInView.click()
    await page.waitForTimeout(300)
  }
  await page.getByRole('button', { name: 'More actions' }).click()
  const menuObsolete = page.getByLabel('Graph obsolete filter')
  await expect(menuObsolete).toBeVisible()
  expect(await obsoleteLabelHeight(menuObsolete)).toBeGreaterThan(0)
  expect(await backgroundAlpha(menuObsolete)).toBe(1)
  expect(await backgroundAlpha(page.getByLabel('Load mode'))).toBe(1)
  // The menu copies share the same height as the inline controls.
  const menuBudget = page.getByLabel('Node budget')
  expect(await menuBudget.evaluate((element) => element.getBoundingClientRect().height)).toBe(
    await menuObsolete.evaluate((element) => element.getBoundingClientRect().height),
  )
  await expect(menuBudget).toHaveAttribute('placeholder', 'Unlimited')
  await page.keyboard.press('Escape')
})

test('focused view hides cross-page, defaults budget to unlimited, and shows every neighbour', async ({
  page,
}) => {
  const subgraphParams: URLSearchParams[] = []
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      subgraphParams.push(url.searchParams)
      const nodes = [
        {
          id: 'memory_101',
          type: 'memory',
          label: 'Focus centre memory',
          depth: 0,
          data: { id: 101, importance: 5 },
        },
        ...Array.from({ length: 149 }, (_, index) => {
          const id = 102 + index
          return {
            id: `memory_${id}`,
            type: 'memory',
            label: `Neighbour ${id}`,
            depth: 1,
            data: { id, importance: 5 },
          }
        }),
      ]
      await route.fulfill(
        json({
          nodes,
          edges: nodes.slice(1).map((node) => ({
            id: `memory_101_${node.id}`,
            source: 'memory_101',
            target: node.id,
            type: 'memory_link',
          })),
          meta: {
            center_node_id: 'memory_101',
            depth: 1,
            node_types: ['memory'],
            max_nodes: 150,
            edge_count: 149,
            truncated: false,
          },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/memories/101') {
      await route.fulfill(
        json({
          id: 101,
          title: 'Focus centre memory',
          content: 'Synthetic.',
          importance: 5,
          keywords: [],
          tags: [],
          project_ids: [],
          linked_memory_ids: [],
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.setViewportSize({ width: 2100, height: 1000 })
  await page.goto('/#/graph?node=memory_101')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: /Neighbour 250/ })).toBeVisible({
    timeout: 15_000,
  })
  // No budget parameter: the focused request is unlimited and the
  // Budget placeholder says so instead of naming a finite default.
  expect(subgraphParams[0]?.get('max_nodes')).toBe('100000')
  await expect(page.getByLabel('Node budget')).toHaveAttribute('placeholder', 'Unlimited')
  await expect(page.getByLabel('Node budget')).toHaveValue('')
  // Cross-page edges are an overview-only control, like Load.
  await expect(page.getByRole('checkbox', { name: 'Cross-page links' })).toHaveCount(0)
  await expect(page.getByLabel('Load mode')).toHaveCount(0)
})

async function registerTwoAnchorFixture(page: Page) {
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  const titles: Record<string, string> = {
    '101': 'Alpha centre memory',
    '201': 'Bravo centre memory',
    '102': 'Shared neighbour memory',
    '103': 'Alpha only memory',
    '202': 'Bravo only memory',
  }
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      const compact = url.searchParams.get('projection') === 'compact'
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_101',
              type: 'memory',
              label: 'Alpha centre memory',
              data: { id: 101, importance: 5 },
            },
            {
              id: 'memory_201',
              type: 'memory',
              label: 'Bravo centre memory',
              data: { id: 201, importance: 5 },
            },
          ],
          edges: [],
          meta: {
            memory_count: 2,
            total_memory_count: 2,
            offset: Number(url.searchParams.get('offset') ?? 0),
            limit: Number(url.searchParams.get('limit') ?? 100),
            has_more: false,
            entity_count: 0,
            project_count: 0,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 0,
            ...(compact
              ? {
                  projection: 'compact',
                  sampled: false,
                  truncated: false,
                  max_nodes: 100,
                  nodes_total: 2,
                  edges_total: 0,
                }
              : {}),
          },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      const centre = url.searchParams.get('node_id')
      const node = (id: number, label: string, depth: number) => ({
        id: `memory_${id}`,
        type: 'memory',
        label,
        depth,
        data: { id, importance: 5 },
      })
      const edge = (id: string, source: number, target: number) => ({
        id,
        source: `memory_${source}`,
        target: `memory_${target}`,
        type: 'memory_link',
      })
      const body =
        centre === 'memory_201'
          ? {
              nodes: [
                node(201, 'Bravo centre memory', 0),
                node(102, 'Shared neighbour memory', 1),
                node(202, 'Bravo only memory', 1),
              ],
              edges: [edge('e3', 201, 102), edge('e4', 201, 202), edge('e-cross', 103, 202)],
            }
          : {
              nodes: [
                node(101, 'Alpha centre memory', 0),
                node(102, 'Shared neighbour memory', 1),
                node(103, 'Alpha only memory', 1),
              ],
              edges: [edge('e1', 101, 102), edge('e2', 102, 103), edge('e-cross', 103, 202)],
            }
      await route.fulfill(
        json({
          ...body,
          meta: {
            center_node_id: centre,
            depth: Number(url.searchParams.get('depth') ?? 1),
            node_types: ['memory'],
            max_nodes: Number(url.searchParams.get('max_nodes') ?? 100),
            edge_count: body.edges.length,
            truncated: false,
          },
        }),
      )
      return
    }
    const memoryMatch = /^\/api\/v1\/memories\/(\d+)$/.exec(url.pathname)
    if (memoryMatch) {
      const id = Number(memoryMatch[1])
      await route.fulfill(
        json({
          id,
          title: titles[String(id)] ?? `Memory ${id}`,
          content: 'Synthetic.',
          context: '',
          keywords: [],
          tags: [],
          importance: 5,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          project_ids: [],
          linked_memory_ids: [],
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })
}

/** Page-space centroids of the memory-coloured node clusters. */
async function memoryNodeClusters(
  page: Page,
  wanted: number,
): Promise<Array<{ x: number; y: number }>> {
  const box = await page.locator('canvas').boundingBox()
  if (!box) throw new Error('Canvas has no box')
  const result = await page
    .locator('canvas')
    .evaluate((canvas: HTMLCanvasElement, count: number) => {
      const context = canvas.getContext('2d')
      if (!context) return null
      const { width, height } = canvas
      const pixels = context.getImageData(0, 0, width, height).data
      const points: Array<{ x: number; y: number }> = []
      for (let y = 0; y < height; y += 2) {
        for (let x = 0; x < width; x += 2) {
          const index = (y * width + x) * 4
          const red = pixels[index] ?? 0
          const green = pixels[index + 1] ?? 0
          const blue = pixels[index + 2] ?? 0
          if (
            (Math.abs(red - 94) < 3 && Math.abs(green - 234) < 3 && Math.abs(blue - 212) < 3) ||
            (Math.abs(red - 56) < 3 && Math.abs(green - 140) < 3 && Math.abs(blue - 127) < 3)
          ) {
            points.push({ x, y })
          }
        }
      }
      if (points.length < count) return null
      const byX = [...points].sort((a, b) => a.x - b.x)
      let centres = Array.from({ length: count }, (_, index) => {
        const pick = byX[Math.round((index * (byX.length - 1)) / Math.max(1, count - 1))]
        return pick ?? (byX[0] as { x: number; y: number })
      })
      if (count === 1)
        centres = [
          {
            x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
            y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
          },
        ]
      for (let iteration = 0; iteration < 12 && count > 1; iteration += 1) {
        const sums = centres.map(() => ({ x: 0, y: 0, n: 0 }))
        for (const point of points) {
          let best = 0
          let bestDistance = Number.POSITIVE_INFINITY
          centres.forEach((centre, index) => {
            const distance = (point.x - centre.x) ** 2 + (point.y - centre.y) ** 2
            if (distance < bestDistance) {
              bestDistance = distance
              best = index
            }
          })
          const bucket = sums[best]
          if (bucket) {
            bucket.x += point.x
            bucket.y += point.y
            bucket.n += 1
          }
        }
        centres = sums.map((bucket, index) =>
          bucket.n > 0
            ? { x: bucket.x / bucket.n, y: bucket.y / bucket.n }
            : (centres[index] as { x: number; y: number }),
        )
      }
      return { width, height, centres }
    }, wanted)
  if (!result) throw new Error(`Expected ${wanted} memory node clusters on the canvas`)
  return result.centres
    .map((centre) => ({
      x: box.x + (centre.x * box.width) / result.width,
      y: box.y + (centre.y * box.height) / result.height,
    }))
    .sort((a, b) => a.x - b.x)
}

async function clusterLabel(page: Page, point: { x: number; y: number }): Promise<string> {
  await page.mouse.move(point.x, point.y, { steps: 3 })
  await page.waitForTimeout(400)
  return page.evaluate(() => {
    const leaf = [...document.querySelectorAll('*')].find(
      (element) =>
        element.childElementCount === 0 && (element.textContent ?? '').trim().endsWith('· memory'),
    )
    return leaf?.textContent?.trim() ?? ''
  })
}

test('shift-click focuses one neighbourhood with a removable chip', async ({ page }) => {
  await registerTwoAnchorFixture(page)
  await page.goto('/#/graph')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await awaitEngineStopped(page)
  await expect(
    page.getByText('Shift-click a node to focus its neighbourhood. Ctrl-click to queue several.'),
  ).toBeVisible()
  const [first] = await memoryNodeClusters(page, 2)
  if (!first) throw new Error('Expected two memory clusters')
  await page.keyboard.down('Shift')
  await page.mouse.click(first.x, first.y)
  await page.keyboard.up('Shift')
  const focused = await expect
    .poll(() => page.url(), { timeout: 4_000 })
    .toContain('node=memory_')
    .then(() => true)
    .catch(() => false)
  if (!focused) {
    // One retry from a fresh measure: under full-suite load the
    // first pair can straddle a selection pan and miss its node.
    const [retry] = await memoryNodeClusters(page, 2)
    if (!retry) throw new Error('Expected two memory clusters on retry')
    await page.keyboard.down('Shift')
    await page.mouse.click(retry.x, retry.y)
    await page.keyboard.up('Shift')
    await expect.poll(() => page.url()).toContain('node=memory_')
  }
  const chips = page.getByRole('group', { name: 'Focused neighbourhoods' })
  await expect(chips).toBeVisible()
  await expect(chips.getByRole('button', { name: /Remove .* from focused set/ })).toHaveCount(1)
  // The focus hint stands down while the chip bar is showing.
  await expect(
    page.getByText('Shift-click a node to focus its neighbourhood. Ctrl-click to queue several.'),
  ).toHaveCount(0)
  await chips.getByRole('button', { name: /Remove .* from focused set/ }).click()
  await expect.poll(() => page.url()).not.toContain('node=')
  await expect(
    page.getByText('Shift-click a node to focus its neighbourhood. Ctrl-click to queue several.'),
  ).toBeVisible({
    timeout: 15_000,
  })
})

test('ctrl-click queues pending chips and Ctrl release commits the union', async ({ page }) => {
  await registerTwoAnchorFixture(page)
  await page.setViewportSize({ width: 2100, height: 1000 })
  await page.goto('/#/graph')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await awaitEngineStopped(page)
  const chipBar = page.getByRole('group', { name: 'Focused neighbourhoods' })
  await page.keyboard.down('Control')
  // One retry from a fresh measure if the first pair straddles
  // the selection pan under load and misses its node.
  let queuedFirst = false
  for (let attempt = 0; attempt < 2 && !queuedFirst; attempt += 1) {
    const [point] = await memoryNodeClusters(page, 2)
    if (!point) throw new Error('Expected two memory clusters')
    await page.mouse.click(point.x, point.y)
    queuedFirst = await expect(chipBar.getByText(/pending focus/))
      .toBeVisible({ timeout: 4_000 })
      .then(() => true)
      .catch(() => false)
  }
  expect(queuedFirst).toBe(true)
  await expect(chipBar).toBeVisible({ timeout: 15_000 })
  expect(page.url()).not.toContain('node=')
  // Re-frame to bring both nodes into view, then queue the
  // still-unqueued node. One retry from a fresh re-frame if the
  // click straddles a pan.
  let queuedSecond = false
  for (let attempt = 0; attempt < 2 && !queuedSecond; attempt += 1) {
    const reframe = page.getByRole('button', { name: 'Re-frame graph' })
    if (await reframe.isVisible().catch(() => false)) {
      await reframe.click()
    } else {
      await page.getByRole('button', { name: 'More actions' }).click()
      await reframe.click()
    }
    await settledCamera(page)
    const queuedText = (await chipBar.textContent()) ?? ''
    let secondPoint: { x: number; y: number } | undefined
    for (const cluster of await memoryNodeClusters(page, 2)) {
      const label = (await clusterLabel(page, cluster)).replace(/ · memory$/, '')
      if (label !== '' && !queuedText.includes(label)) secondPoint = cluster
    }
    if (!secondPoint) throw new Error('Second node cluster not identified')
    await page.mouse.click(secondPoint.x, secondPoint.y)
    queuedSecond = await expect
      .poll(() => chipBar.getByText(/memory #\d+/).count(), { timeout: 4_000 })
      .toBe(2)
      .then(() => true)
      .catch(() => false)
  }
  expect(queuedSecond).toBe(true)
  await page.keyboard.up('Control')
  await expect.poll(() => page.url()).toContain('node=memory_101')
  await expect.poll(() => page.url()).toContain('node=memory_201')
  // Union: shared neighbour once, both centres and both-only nodes,
  // and the cross-neighbourhood edge counted in the edge total.
  await expect(page.getByRole('button', { name: /Shared neighbour memory/ })).toHaveCount(1, {
    timeout: 15_000,
  })
  await expect(page.getByRole('button', { name: /Alpha only memory/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Bravo only memory/ })).toBeVisible()
  await expect(page.getByText(/5 edges/)).toBeVisible()
  await expect(chipBar.getByRole('button', { name: /Remove .* from focused set/ })).toHaveCount(2)
})

test('Escape cancels a pending multi-focus queue with no commit', async ({ page }) => {
  await registerTwoAnchorFixture(page)
  await page.goto('/#/graph')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await awaitEngineStopped(page)
  const chipBar = page.getByRole('group', { name: 'Focused neighbourhoods' })
  await page.keyboard.down('Control')
  let queuedFirst = false
  for (let attempt = 0; attempt < 2 && !queuedFirst; attempt += 1) {
    const [point] = await memoryNodeClusters(page, 2)
    if (!point) throw new Error('Expected two memory clusters')
    await page.mouse.click(point.x, point.y)
    queuedFirst = await expect(chipBar.getByText(/pending focus/))
      .toBeVisible({ timeout: 4_000 })
      .then(() => true)
      .catch(() => false)
  }
  expect(queuedFirst).toBe(true)
  await page.keyboard.press('Escape')
  await page.keyboard.up('Control')
  await expect(chipBar).toHaveCount(0)
  expect(page.url()).not.toContain('node=')
  await expect(
    page.getByText('Shift-click a node to focus its neighbourhood. Ctrl-click to queue several.'),
  ).toBeVisible()
})

test('two-anchor focus URL round-trips reload and history, chip removal drops one anchor', async ({
  page,
}) => {
  await registerTwoAnchorFixture(page)
  await page.goto('/#/graph?node=memory_101&node=memory_201')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  const chips = page.getByRole('group', { name: 'Focused neighbourhoods' })
  await expect(chips.getByRole('button', { name: /Remove .* from focused set/ })).toHaveCount(2, {
    timeout: 15_000,
  })
  await expect(page.getByRole('button', { name: /Shared neighbour memory/ })).toHaveCount(1)
  await page.reload()
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect(chips.getByRole('button', { name: /Remove .* from focused set/ })).toHaveCount(2, {
    timeout: 15_000,
  })
  await chips.getByRole('button', { name: /Remove memory #201 from focused set/ }).click()
  await expect.poll(() => page.url()).not.toContain('node=memory_201')
  await expect.poll(() => page.url()).toContain('node=memory_101')
  await page.goBack()
  await expect.poll(() => page.url()).toContain('node=memory_201')
  await expect(chips.getByRole('button', { name: /Remove .* from focused set/ })).toHaveCount(2)
})

test('single canvas click inside a focused view opens detail without refocusing', async ({
  page,
}) => {
  await registerTwoAnchorFixture(page)
  await page.goto('/#/graph?node=memory_101')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await awaitEngineStopped(page)
  // Identify the shared neighbour by hover tooltip when it
  // answers; otherwise click clusters until its detail opens
  // (each click re-centres on the picked node, so re-measure).
  let target: { x: number; y: number } | undefined
  for (const cluster of await memoryNodeClusters(page, 3)) {
    const label = await clusterLabel(page, cluster)
    if (label.startsWith('Shared neighbour memory')) target = cluster
  }
  if (target) {
    await page.mouse.click(target.x, target.y)
  } else {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const [firstCluster] = await memoryNodeClusters(page, 3)
      if (!firstCluster) break
      await page.mouse.click(firstCluster.x, firstCluster.y)
      if (
        await page
          .getByRole('heading', { name: 'Shared neighbour memory' })
          .isVisible()
          .catch(() => false)
      ) {
        break
      }
      await page.waitForTimeout(500)
    }
  }
  await expect(page.getByRole('heading', { name: 'Shared neighbour memory' })).toBeVisible({
    timeout: 15_000,
  })
  expect(page.url()).toContain('node=memory_101')
  expect(page.url()).toContain('browserId=102')
  expect(page.url()).not.toContain('node=memory_102')
})

async function registerLayoutFixture(page: Page) {
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      const compact = url.searchParams.get('projection') === 'compact'
      await route.fulfill(
        json({
          nodes: [
            { id: 'project_7', type: 'project', label: 'Layout project A', data: { id: 7 } },
            { id: 'project_8', type: 'project', label: 'Layout project B', data: { id: 8 } },
            ...[101, 102, 103].map((id) => ({
              id: `memory_${id}`,
              type: 'memory',
              label: `Alpha member ${id}`,
              data: { id, importance: 5, project_id: 7 },
            })),
            ...[201, 202, 203].map((id) => ({
              id: `memory_${id}`,
              type: 'memory',
              label: `Bravo member ${id}`,
              data: { id, importance: 5, project_id: 8 },
            })),
          ],
          edges: [
            { id: 'e_chain_a1', source: 'memory_101', target: 'memory_102', type: 'memory_link' },
            { id: 'e_chain_a2', source: 'memory_102', target: 'memory_103', type: 'memory_link' },
            { id: 'e_chain_b1', source: 'memory_201', target: 'memory_202', type: 'memory_link' },
            { id: 'e_chain_b2', source: 'memory_202', target: 'memory_203', type: 'memory_link' },
            { id: 'e_cross_1', source: 'memory_101', target: 'memory_201', type: 'memory_link' },
            { id: 'e_cross_2', source: 'memory_102', target: 'memory_202', type: 'memory_link' },
          ],
          meta: {
            memory_count: 6,
            total_memory_count: 6,
            offset: Number(url.searchParams.get('offset') ?? 0),
            limit: Number(url.searchParams.get('limit') ?? 100),
            has_more: false,
            entity_count: 0,
            project_count: 2,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 6,
            ...(compact
              ? {
                  projection: 'compact',
                  sampled: false,
                  truncated: false,
                  max_nodes: 100,
                  nodes_total: 8,
                  edges_total: 6,
                }
              : {}),
          },
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })
}

/** Page-space centroids of the two project-node clusters. */
async function projectNodeClusters(page: Page): Promise<Array<{ x: number; y: number }>> {
  const box = await page.locator('canvas').boundingBox()
  if (!box) throw new Error('Canvas has no box')
  const result = await page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext('2d')
    if (!context) return null
    const { width, height } = canvas
    const pixels = context.getImageData(0, 0, width, height).data
    const points: Array<{ x: number; y: number }> = []
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const index = (y * width + x) * 4
        const red = pixels[index] ?? 0
        const green = pixels[index + 1] ?? 0
        const blue = pixels[index + 2] ?? 0
        if (
          (red >= 100 && red <= 150 && green >= 145 && green <= 195 && blue >= 190) ||
          (red >= 90 && red <= 110 && green >= 126 && green <= 142 && blue >= 165 && blue <= 181)
        ) {
          points.push({ x, y })
        }
      }
    }
    if (points.length < 10) return null
    const byX = [...points].sort((a, b) => a.x - b.x)
    let centres = [
      byX[0] as { x: number; y: number },
      byX[byX.length - 1] as { x: number; y: number },
    ]
    for (let iteration = 0; iteration < 12; iteration += 1) {
      const sums = centres.map(() => ({ x: 0, y: 0, n: 0 }))
      for (const point of points) {
        const d0 = (point.x - (centres[0]?.x ?? 0)) ** 2 + (point.y - (centres[0]?.y ?? 0)) ** 2
        const d1 = (point.x - (centres[1]?.x ?? 0)) ** 2 + (point.y - (centres[1]?.y ?? 0)) ** 2
        const bucket = sums[d0 <= d1 ? 0 : 1]
        if (bucket) {
          bucket.x += point.x
          bucket.y += point.y
          bucket.n += 1
        }
      }
      centres = sums.map((bucket, index) =>
        bucket.n > 0
          ? { x: bucket.x / bucket.n, y: bucket.y / bucket.n }
          : (centres[index] as { x: number; y: number }),
      )
    }
    return { width, height, centres }
  })
  if (!result) throw new Error('Expected two project clusters on the canvas')
  return result.centres
    .map((centre) => ({
      x: box.x + (centre.x * box.width) / result.width,
      y: box.y + (centre.y * box.height) / result.height,
    }))
    .sort((a, b) => a.x - b.x)
}

test('freeze holds a dragged node in place and resume lets it relax', async ({ page }) => {
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/graph') {
      const compact = url.searchParams.get('projection') === 'compact'
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_101',
              type: 'memory',
              label: 'Settled memory',
              data: { id: 101, importance: 5 },
            },
            { id: 'project_7', type: 'project', label: 'Settled project', data: { id: 7 } },
          ],
          edges: [
            {
              id: 'memory_101_project_7',
              source: 'memory_101',
              target: 'project_7',
              type: 'memory_project',
            },
          ],
          meta: {
            memory_count: 1,
            total_memory_count: 1,
            offset: Number(url.searchParams.get('offset') ?? 0),
            limit: Number(url.searchParams.get('limit') ?? 100),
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
            ...(compact
              ? {
                  projection: 'compact',
                  sampled: false,
                  truncated: false,
                  max_nodes: 100,
                  nodes_total: 2,
                  edges_total: 1,
                }
              : {}),
          },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/memories/101') {
      await route.fulfill(
        json({
          id: 101,
          title: 'Settled memory',
          content: 'Synthetic.',
          context: '',
          keywords: [],
          tags: [],
          importance: 5,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          project_ids: [7],
          linked_memory_ids: [],
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.setViewportSize({ width: 2100, height: 1000 })
  await page.goto('/#/graph')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await awaitEngineStopped(page)
  const box = await page.locator('canvas').boundingBox()
  if (!box) throw new Error('Canvas has no box')
  const toPage = (node: CopperCentroid) => ({
    x: box.x + (node.x * box.width) / node.width,
    y: box.y + (node.y * box.height) / node.height,
  })
  const before = toPage(await findStableMemoryCentroid(page))
  const freeze = page.getByRole('button', { name: /Freeze layout|Resume layout/ })
  await freeze.click()
  await expect(freeze).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-layout-frozen="true"]')).toHaveCount(1)
  // Drag the only memory node away from its settled spot.
  await page.mouse.move(before.x, before.y)
  await page.mouse.down()
  await page.mouse.move(before.x + 90, before.y + 30, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(2000)
  const held = toPage(await findStableMemoryCentroid(page))
  const heldDistance = Math.hypot(held.x - before.x, held.y - before.y)
  expect(heldDistance).toBeGreaterThan(50)
  // Resume: pins clear and the node relaxes away from the held spot.
  await freeze.click()
  await expect(freeze).toHaveAttribute('aria-pressed', 'false')
  await page.waitForTimeout(3000)
  const relaxed = toPage(await findStableMemoryCentroid(page))
  expect(Math.hypot(relaxed.x - held.x, relaxed.y - held.y)).toBeGreaterThan(30)
})

test('spread separates project clusters, cross-links remain, and freeze locks it', async ({
  page,
}) => {
  await registerLayoutFixture(page)
  await page.setViewportSize({ width: 2100, height: 1000 })
  await page.goto('/#/graph')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await awaitEngineStopped(page)
  // Members are grouped only by project_id (no member-to-hub
  // edges). Tangled, they diffuse between the hubs; spread pulls
  // each project tight around its hub. Fit-to-view normalises
  // absolute distances, so the discriminator is the fraction of
  // member pixels sitting within 30% of the hub separation of
  // their nearest hub.
  const hubConcentration = () =>
    page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
      const context = canvas.getContext('2d')
      if (!context) return null
      const { width, height } = canvas
      const pixels = context.getImageData(0, 0, width, height).data
      const classify = (index: number) => {
        const red = pixels[index] ?? 0
        const green = pixels[index + 1] ?? 0
        const blue = pixels[index + 2] ?? 0
        const project =
          (red >= 100 && red <= 150 && green >= 145 && green <= 195 && blue >= 190) ||
          (red >= 90 && red <= 110 && green >= 126 && green <= 142 && blue >= 165 && blue <= 181)
        const memory =
          (Math.abs(red - 94) < 3 && Math.abs(green - 234) < 3 && Math.abs(blue - 212) < 3) ||
          (Math.abs(red - 56) < 3 && Math.abs(green - 140) < 3 && Math.abs(blue - 127) < 3)
        return project ? 'project' : memory ? 'memory' : null
      }
      const hubs: Array<{ x: number; y: number }> = []
      const members: Array<{ x: number; y: number }> = []
      for (let y = 0; y < height; y += 2) {
        for (let x = 0; x < width; x += 2) {
          const kind = classify((y * width + x) * 4)
          if (kind === 'project') hubs.push({ x, y })
          else if (kind === 'memory') members.push({ x, y })
        }
      }
      if (hubs.length < 10 || members.length < 10) return null
      const byX = [...hubs].sort((a, b) => a.x - b.x)
      let centres = [
        byX[0] as { x: number; y: number },
        byX[byX.length - 1] as { x: number; y: number },
      ]
      for (let iteration = 0; iteration < 12; iteration += 1) {
        const sums = centres.map(() => ({ x: 0, y: 0, n: 0 }))
        for (const point of hubs) {
          const d0 = (point.x - (centres[0]?.x ?? 0)) ** 2 + (point.y - (centres[0]?.y ?? 0)) ** 2
          const d1 = (point.x - (centres[1]?.x ?? 0)) ** 2 + (point.y - (centres[1]?.y ?? 0)) ** 2
          const bucket = sums[d0 <= d1 ? 0 : 1]
          if (bucket) {
            bucket.x += point.x
            bucket.y += point.y
            bucket.n += 1
          }
        }
        centres = sums.map((bucket, index) =>
          bucket.n > 0
            ? { x: bucket.x / bucket.n, y: bucket.y / bucket.n }
            : (centres[index] as { x: number; y: number }),
        )
      }
      const [ha, hb] = centres as [{ x: number; y: number }, { x: number; y: number }]
      const hubDistance = Math.hypot(ha.x - hb.x, ha.y - hb.y)
      const near = members.filter(
        (point) =>
          Math.min(
            Math.hypot(point.x - ha.x, point.y - ha.y),
            Math.hypot(point.x - hb.x, point.y - hb.y),
          ) <=
          hubDistance * 0.3,
      ).length
      return { hubDistance, nearFraction: near / members.length }
    })
  const tangledStats = await hubConcentration()
  if (!tangledStats) throw new Error('Expected hub and member pixels before spread')
  const spread = page.getByRole('button', { name: 'Spread by project' })
  await spread.click()
  await expect(spread).toHaveAttribute('aria-pressed', 'true')
  await awaitEngineStopped(page)
  const spreadStats = await hubConcentration()
  if (!spreadStats) throw new Error('Expected hub and member pixels after spread')
  expect(spreadStats.hubDistance).toBeGreaterThan(350)
  expect(spreadStats.nearFraction).toBeGreaterThan(tangledStats.nearFraction + 0.2)
  expect(spreadStats.nearFraction).toBeGreaterThan(0.6)
  // Cross-project links remain drawn between the lobes.
  await expect(page.getByText(/6 edges/)).toBeVisible()
  // Freeze locks the separated arrangement in place.
  await page.getByRole('button', { name: /Freeze layout|Resume layout/ }).click()
  await page.waitForTimeout(1500)
  const [a2, b2] = await projectNodeClusters(page)
  if (!a2 || !b2) throw new Error('Expected two project clusters while frozen')
  expect(Math.hypot(a2.x - b2.x, a2.y - b2.y)).toBeGreaterThan(300)
})

test('new data arriving while frozen does not disturb frozen nodes', async ({ page }) => {
  await page.route('**/.well-known', (route) =>
    route.fulfill(
      json({
        schema_version: 1,
        capabilities: { planning: true, skills: true, files: true, activity_stream: true },
      }),
    ),
  )
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/activity/stream') {
      await new Promise((resolve) => setTimeout(resolve, 5000))
      const payload = {
        seq: 31,
        entity_type: 'memory',
        entity_id: 999,
        action: 'created',
        snapshot: { id: 999, title: 'Late arrival memory', importance: 5 },
        actor: 'stream',
        created_at: '2026-01-04T00:00:00Z',
      }
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: `event: activity\ndata: ${JSON.stringify(payload)}\n\n`,
      })
      return
    }
    if (url.pathname === '/api/v1/graph') {
      const compact = url.searchParams.get('projection') === 'compact'
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_101',
              type: 'memory',
              label: 'Settled memory',
              data: { id: 101, importance: 5 },
            },
            { id: 'project_7', type: 'project', label: 'Settled project', data: { id: 7 } },
          ],
          edges: [
            {
              id: 'memory_101_project_7',
              source: 'memory_101',
              target: 'project_7',
              type: 'memory_project',
            },
          ],
          meta: {
            memory_count: 1,
            total_memory_count: 1,
            offset: Number(url.searchParams.get('offset') ?? 0),
            limit: Number(url.searchParams.get('limit') ?? 100),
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
            ...(compact
              ? {
                  projection: 'compact',
                  sampled: false,
                  truncated: false,
                  max_nodes: 100,
                  nodes_total: 2,
                  edges_total: 1,
                }
              : {}),
          },
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_999',
              type: 'memory',
              label: 'Late arrival memory',
              depth: 0,
              data: { id: 999, importance: 5 },
            },
            {
              id: 'memory_101',
              type: 'memory',
              label: 'Settled memory',
              depth: 1,
              data: { id: 101, importance: 5 },
            },
          ],
          edges: [
            {
              id: 'memory_999_memory_101',
              source: 'memory_999',
              target: 'memory_101',
              type: 'memory_link',
            },
          ],
          meta: {
            center_node_id: 'memory_999',
            depth: 1,
            node_types: ['memory'],
            max_nodes: 25,
            edge_count: 1,
            truncated: false,
          },
        }),
      )
      return
    }
    const memoryMatch = /^\/api\/v1\/memories\/(\d+)$/.exec(url.pathname)
    if (memoryMatch) {
      const id = Number(memoryMatch[1])
      await route.fulfill(
        json({
          id,
          title: id === 999 ? 'Late arrival memory' : 'Settled memory',
          content: 'Synthetic.',
          context: '',
          keywords: [],
          tags: [],
          importance: 5,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          project_ids: [],
          linked_memory_ids: [],
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.setViewportSize({ width: 2100, height: 1000 })
  await page.goto('/#/graph')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await awaitEngineStopped(page)
  const box = await page.locator('canvas').boundingBox()
  if (!box) throw new Error('Canvas has no box')
  const toPage = (node: CopperCentroid) => ({
    x: box.x + (node.x * box.width) / node.width,
    y: box.y + (node.y * box.height) / node.height,
  })
  const before = toPage(await findStableMemoryCentroid(page))
  const freeze = page.getByRole('button', { name: /Freeze layout|Resume layout/ })
  await freeze.click()
  await expect(freeze).toHaveAttribute('aria-pressed', 'true')
  // The delayed created frame lands while frozen: the new node
  // joins the view, the frozen node does not move, freeze holds.
  await expect(page.getByRole('button', { name: /Late arrival memory/ })).toBeVisible({
    timeout: 20_000,
  })
  await expect(freeze).toHaveAttribute('aria-pressed', 'true')
  const clusters = await memoryNodeClusters(page, 2)
  const nearest = clusters.reduce((best, cluster) =>
    Math.hypot(cluster.x - before.x, cluster.y - before.y) <
    Math.hypot(best.x - before.x, best.y - before.y)
      ? cluster
      : best,
  )
  expect(Math.hypot(nearest.x - before.x, nearest.y - before.y)).toBeLessThan(14)
})

for (const loadMode of ['compact', 'sequential', 'parallel'] as const) {
  test(`activity access highlight rings the accessed node briefly in ${loadMode} load`, async ({
    page,
  }) => {
    // Registered after the file's beforeEach stub, so this stream-on
    // capabilities answer wins for this test.
    await page.route('**/.well-known', (route) =>
      route.fulfill(
        json({
          schema_version: 1,
          capabilities: { planning: true, skills: true, files: true, activity_stream: true },
        }),
      ),
    )
    await page.route('**/health', (route) =>
      route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
    )
    await page.route('**/api/v1/**', async (route) => {
      const url = new URL(route.request().url())
      if (url.pathname === '/api/v1/auth/info') {
        await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
        return
      }
      if (url.pathname === '/.well-known') {
        await route.fulfill(
          json({
            schema_version: 1,
            capabilities: { planning: true, skills: true, files: true, activity_stream: true },
          }),
        )
        return
      }
      if (url.pathname === '/api/v1/activity/stream') {
        const payload = {
          seq: 21,
          entity_type: 'memory',
          entity_id: 102,
          action: 'read',
          actor: 'stream',
          created_at: '2026-01-04T00:00:00Z',
        }
        await route.fulfill({
          status: 200,
          contentType: 'text/event-stream',
          body: `event: activity\ndata: ${JSON.stringify(payload)}\n\n`,
        })
        return
      }
      if (url.pathname === '/api/v1/graph') {
        await route.fulfill(
          json({
            nodes: [
              {
                id: 'memory_101',
                type: 'memory',
                label: 'Highlight centre memory',
                data: { id: 101, importance: 5 },
              },
              {
                id: 'memory_102',
                type: 'memory',
                label: 'Highlight accessed memory',
                data: { id: 102, importance: 5 },
              },
              {
                id: 'project_7',
                type: 'project',
                label: 'Highlight project',
                data: { id: 7 },
              },
            ],
            edges: [
              {
                id: 'memory_101_memory_102',
                source: 'memory_101',
                target: 'memory_102',
                type: 'memory_link',
              },
              {
                id: 'memory_102_project_7',
                source: 'memory_102',
                target: 'project_7',
                type: 'memory_project',
              },
            ],
            meta: {
              memory_count: 2,
              total_memory_count: 2,
              offset: Number(url.searchParams.get('offset') ?? 0),
              limit: Number(url.searchParams.get('limit') ?? 100),
              has_more: false,
              entity_count: 0,
              project_count: 1,
              document_count: 0,
              code_artifact_count: 0,
              file_count: 0,
              skill_count: 0,
              plan_count: 0,
              task_count: 0,
              edge_count: 2,
              ...(url.searchParams.get('projection') === 'compact'
                ? {
                    projection: 'compact',
                    sampled: false,
                    truncated: false,
                    max_nodes: 100,
                    nodes_total: 3,
                    edges_total: 2,
                  }
                : {}),
            },
          }),
        )
        return
      }
      if (url.pathname === '/api/v1/activity') {
        await route.fulfill(json({ events: [], total: 0, limit: 20, offset: 0 }))
        return
      }
      await route.fulfill(json({ error: 'unexpected test request' }, 500))
    })

    await page.goto(`/#/graph?load=${loadMode}`)
    await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: /Highlight accessed memory/ })).toBeVisible()
    // Automatic while the stream is connected: no toggle exists.
    await expect(
      page.getByRole('button', { name: 'Toggle activity access highlight' }),
    ).toHaveCount(0)
    const highlighted = page.locator('[data-access-highlight="memory_102"]')
    await expect(highlighted).toHaveCount(1, { timeout: 15_000 })
    const countAccessPixels = () =>
      page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Canvas context missing')
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
        let count = 0
        for (let offset = 0; offset < pixels.length; offset += 4) {
          // Light-theme access ring #b45309 (180, 83, 9), antialiased edges
          // counted with the same small tolerance as the colour asserts above.
          if (
            Math.abs((pixels[offset] ?? 0) - 180) < 8 &&
            Math.abs((pixels[offset + 1] ?? 0) - 83) < 8 &&
            Math.abs((pixels[offset + 2] ?? 0) - 9) < 8
          ) {
            count += 1
          }
        }
        return count
      })
    await expect.poll(countAccessPixels, { timeout: 15_000 }).toBeGreaterThan(0)
    // Selecting another node keeps its own detail working while the
    // access highlight is live; the camera and selection are untouched
    // by the highlight itself.
    await page.getByRole('button', { name: /Highlight centre memory/ }).click()
    await expect(page.getByText('Select a node to inspect its record.')).toHaveCount(0)
    // The highlight expires on its own shortly after.
    await expect
      .poll(async () => page.locator('[data-access-highlight]').count(), { timeout: 15_000 })
      .toBe(0)
    await expect.poll(countAccessPixels, { timeout: 15_000 }).toBe(0)
  })
}

test('truncated board title reveals its full text in a hover tooltip', async ({ page }) => {
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem(
        'forgetful-ui.graph-layout',
        JSON.stringify({
          version: 2,
          leftOpen: true,
          leftWidth: 512,
          rightWidth: 300,
          streamOpen: false,
          streamPct: 50,
          inViewOpen: true,
        }),
      )
    } catch {
      // Storage unavailable: the default column width applies.
    }
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/memories/101') {
      await route.fulfill(json({ id: 101, title: 'Synthetic graph memory', content: 'Focused.' }))
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      await route.fulfill(
        json({
          nodes: [
            {
              id: 'memory_101',
              type: 'memory',
              label: 'Synthetic graph memory',
              depth: 0,
              data: { importance: 5 },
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
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })

  await page.goto('/#/graph?memory=101')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('[data-graph-engine]')).toHaveAttribute(
    'data-graph-engine',
    'stopped',
    {
      timeout: 15_000,
    },
  )
  const title = page.locator('[aria-label="Graph canvas"] h2', {
    hasText: 'Graph around memory #101',
  })
  await expect(title).toBeVisible()
  // The title really is truncated in this narrow row...
  const truncated = await title.evaluate((el) => {
    const span = el.querySelector('span span')
    return span ? span.scrollWidth > span.clientWidth + 1 : false
  })
  expect(truncated).toBe(true)
  // ...and hovering it renders the CSS tooltip bubble (not just a
  // DOM node): computed display flips from none to block.
  await title.hover()
  const tooltip = page.getByRole('tooltip')
  await expect(tooltip).toBeVisible()
  await expect(tooltip).toHaveText('Graph around memory #101')
})

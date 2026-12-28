import { expect, type Page, test } from '@playwright/test'

const json = (body: unknown, status = 200) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(body),
})

interface PageApiOptions {
  capabilities?: Record<string, unknown>
  capabilitiesStatus?: number
  memories?: unknown[]
  activity?: unknown[]
  projects?: unknown[]
  plans?: unknown[]
  taskSummaries?: unknown[]
  taskDetails?: unknown[]
  documents?: unknown[]
  codeArtifacts?: unknown[]
  files?: unknown[]
  skills?: unknown[]
  skillLinks?: Record<string, unknown>
  entities?: unknown[]
  entityMemories?: Record<string, unknown>
  entityRelationships?: Record<string, unknown>
}

const syntheticProject = {
  id: 1,
  name: 'Synthetic project',
  description: 'Synthetic project description.',
  notes: 'Synthetic project notes.',
  project_type: 'development',
  status: 'active',
  repo_name: 'synthetic/repo',
  memory_count: 12,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

const syntheticPlan = {
  id: 55,
  title: 'Synthetic plan',
  project_id: 1,
  goal: 'Synthetic plan goal.',
  context: 'Synthetic plan context.',
  status: 'active',
  external_ref: 'synthetic-ref',
  task_count: 2,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

const syntheticTaskSummary = {
  id: 66,
  plan_id: 55,
  title: 'Synthetic task',
  state: 'doing',
  priority: 'P1',
  assigned_agent: 'synthetic-agent',
  version: 2,
  criteria_met: 1,
  criteria_total: 2,
  blocked: false,
  dependency_ids: [] as number[],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

const syntheticTaskDetail = {
  id: 66,
  plan_id: 55,
  title: 'Synthetic task',
  description: 'Synthetic task description.',
  state: 'doing',
  priority: 'P1',
  assigned_agent: 'synthetic-agent',
  version: 2,
  criteria: [
    { id: 1, task_id: 66, description: 'Synthetic criterion one', met: true },
    { id: 2, task_id: 66, description: 'Synthetic criterion two', met: false },
  ],
  dependency_ids: [] as number[],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

const syntheticTaskAllSummary = {
  ...syntheticTaskSummary,
  id: 67,
  title: 'Synthetic all-met task',
  criteria_met: 2,
  criteria_total: 2,
}

const syntheticTaskAllDetail = {
  ...syntheticTaskDetail,
  id: 67,
  title: 'Synthetic all-met task',
  criteria: [
    { id: 3, task_id: 67, description: 'All-met criterion one', met: true },
    { id: 4, task_id: 67, description: 'All-met criterion two', met: true },
  ],
}

const syntheticWrongPlanTask = {
  ...syntheticTaskDetail,
  id: 77,
  plan_id: 999,
  title: 'Task belonging to a different plan',
}

const syntheticDocument = {
  id: 73,
  title: 'Synthetic document',
  description: 'Synthetic document description.',
  content: '# Synthetic document\n\n<script>window.__xss = true</script>',
  document_type: 'markdown',
  filename: 'synthetic.md',
  size_bytes: 128,
  tags: ['fixture', 'document'],
  project_id: 1,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

const syntheticCode = {
  id: 74,
  title: 'Synthetic code artifact',
  description: 'Synthetic code description.',
  code: 'const synthetic = true\n'.repeat(20),
  language: 'typescript',
  tags: ['fixture', 'code'],
  project_id: 1,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

const syntheticFile = {
  id: 75,
  filename: 'synthetic.png',
  description: 'Synthetic file description.',
  mime_type: 'image/png',
  size_bytes: 2048,
  tags: ['fixture', 'file'],
  project_id: 1,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

const syntheticFileDetail = {
  ...syntheticFile,
  data: 'c2VjcmV0LWJpbmFyeS1kYXRh',
}

const syntheticSkill = {
  id: 76,
  name: 'synthetic-skill',
  description: 'Synthetic skill description.',
  content: '# Synthetic skill\n\nDo the synthetic steps.',
  license: 'MIT',
  compatibility: 'Synthetic environment.',
  allowed_tools: ['Read'],
  metadata: { author: 'fixture' },
  tags: ['fixture', 'skill'],
  importance: 8,
  project_id: 1,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

const syntheticSkillLinks = {
  memory_ids: [901],
  file_ids: [75],
  code_artifact_ids: [74],
  document_ids: [73],
}

const syntheticEntity = {
  id: 81,
  name: 'Synthetic entity',
  entity_type: 'Individual',
  custom_type: null,
  tags: ['fixture', 'entity'],
  aka: ['Syn entity'],
  project_ids: [1],
  notes: 'Synthetic entity notes.',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

const syntheticEntityMemories = {
  memory_ids: [901],
  count: 1,
  memories: [{ id: 901, title: 'Synthetic dashboard memory' }],
}

const syntheticEntityRelationships = {
  relationships: [
    {
      id: 15,
      source_entity_id: 81,
      target_entity_id: 82,
      relationship_type: 'works_at',
    },
  ],
  total: 1,
}

function pageSlice<T>(
  items: T[],
  url: URL,
): { items: T[]; total: number; limit: number; offset: number } {
  const limit = Number(url.searchParams.get('limit') ?? 20)
  const offset = Number(url.searchParams.get('offset') ?? 0)
  return { items: items.slice(offset, offset + limit), total: items.length, limit, offset }
}

async function installBaseApi(page: Page, options: PageApiOptions = {}) {
  const requests: URL[] = []
  await page.route('**/health', (route) =>
    route.fulfill(json({ status: 'healthy', service: 'Forgetful' })),
  )
  await page.route('**/.well-known', (route) =>
    route.fulfill(
      json(
        options.capabilities ?? {
          schema_version: 1,
          capabilities: { planning: true, skills: false, files: false, activity_stream: false },
        },
        options.capabilitiesStatus ?? 200,
      ),
    ),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/memories') {
      const q = url.searchParams.get('q')
      const all = (options.memories ?? []).filter((item) => {
        if (q === null) return true
        const needle = q.toLowerCase()
        const record = item as { title?: string; content?: string; context?: string | null }
        const title = record.title ?? ''
        const content = record.content ?? ''
        const context = record.context ?? ''
        const haystack = `${title}\n${content}\n${context}`.toLowerCase()
        return haystack.includes(needle)
      })
      const limit = Number(url.searchParams.get('limit') ?? 20)
      const offset = Number(url.searchParams.get('offset') ?? 0)
      await route.fulfill(
        json({
          memories: all.slice(offset, offset + limit),
          total: all.length,
          limit,
          offset,
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/activity') {
      await route.fulfill(
        json({
          events: options.activity ?? [],
          total: options.activity?.length ?? 0,
          limit: Number(url.searchParams.get('limit') ?? 50),
          offset: Number(url.searchParams.get('offset') ?? 0),
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/projects') {
      const status = url.searchParams.get('status')
      const repoName = url.searchParams.get('repo_name')
      const all = (options.projects ?? []).filter(
        (item) =>
          (status === null || (item as { status?: string }).status === status) &&
          (repoName === null || (item as { repo_name?: string }).repo_name === repoName),
      )
      const page = pageSlice(all, url)
      await route.fulfill(
        json({ projects: page.items, total: page.total, limit: page.limit, offset: page.offset }),
      )
      return
    }
    const projectMatch = /^\/api\/v1\/projects\/(\d+)$/.exec(url.pathname)
    if (projectMatch?.[1]) {
      const id = Number(projectMatch[1])
      await route.fulfill(
        json(
          (options.projects ?? []).find((item) => (item as { id?: number }).id === id) ??
            syntheticProject,
        ),
      )
      return
    }
    if (url.pathname === '/api/v1/plans') {
      const projectId = url.searchParams.get('project_id')
      const status = url.searchParams.get('status')
      const all = (options.plans ?? []).filter(
        (item) =>
          (projectId === null ||
            String((item as { project_id?: number }).project_id) === projectId) &&
          (status === null || (item as { status?: string }).status === status),
      )
      const page = pageSlice(all, url)
      await route.fulfill(
        json({ plans: page.items, total: page.total, limit: page.limit, offset: page.offset }),
      )
      return
    }
    const planMatch = /^\/api\/v1\/plans\/(\d+)$/.exec(url.pathname)
    if (planMatch?.[1]) {
      const id = Number(planMatch[1])
      await route.fulfill(
        json(
          (options.plans ?? []).find((item) => (item as { id?: number }).id === id) ??
            syntheticPlan,
        ),
      )
      return
    }
    if (url.pathname === '/api/v1/tasks') {
      const planId = Number(url.searchParams.get('plan_id'))
      const state = url.searchParams.get('state')
      const priority = url.searchParams.get('priority')
      const all = (options.taskSummaries ?? []).filter(
        (item) =>
          Number((item as { plan_id?: number }).plan_id) === planId &&
          (state === null || (item as { state?: string }).state === state) &&
          (priority === null || (item as { priority?: string }).priority === priority),
      )
      const page = pageSlice(all, url)
      await route.fulfill(
        json({ tasks: page.items, total: page.total, limit: page.limit, offset: page.offset }),
      )
      return
    }
    const taskMatch = /^\/api\/v1\/tasks\/(\d+)$/.exec(url.pathname)
    if (taskMatch?.[1]) {
      const id = Number(taskMatch[1])
      await route.fulfill(
        json(
          (options.taskDetails ?? []).find((item) => (item as { id?: number }).id === id) ??
            syntheticTaskDetail,
        ),
      )
      return
    }
    if (url.pathname === '/api/v1/documents') {
      const projectId = url.searchParams.get('project_id')
      const documentType = url.searchParams.get('document_type')
      const all = (options.documents ?? []).filter(
        (item) =>
          (projectId === null ||
            String((item as { project_id?: number }).project_id) === projectId) &&
          (documentType === null ||
            (item as { document_type?: string }).document_type === documentType),
      )
      const page = pageSlice(all, url)
      await route.fulfill(
        json({ documents: page.items, total: page.total, limit: page.limit, offset: page.offset }),
      )
      return
    }
    const documentMatch = /^\/api\/v1\/documents\/(\d+)$/.exec(url.pathname)
    if (documentMatch?.[1]) {
      const id = Number(documentMatch[1])
      await route.fulfill(
        json(
          (options.documents ?? []).find((item) => (item as { id?: number }).id === id) ??
            syntheticDocument,
        ),
      )
      return
    }
    if (url.pathname === '/api/v1/code-artifacts') {
      const projectId = url.searchParams.get('project_id')
      const language = url.searchParams.get('language')
      const all = (options.codeArtifacts ?? []).filter(
        (item) =>
          (projectId === null ||
            String((item as { project_id?: number }).project_id) === projectId) &&
          (language === null || (item as { language?: string }).language === language),
      )
      const page = pageSlice(all, url)
      await route.fulfill(
        json({
          code_artifacts: page.items,
          total: page.total,
          limit: page.limit,
          offset: page.offset,
        }),
      )
      return
    }
    const codeMatch = /^\/api\/v1\/code-artifacts\/(\d+)$/.exec(url.pathname)
    if (codeMatch?.[1]) {
      const id = Number(codeMatch[1])
      await route.fulfill(
        json(
          (options.codeArtifacts ?? []).find((item) => (item as { id?: number }).id === id) ??
            syntheticCode,
        ),
      )
      return
    }
    if (url.pathname === '/api/v1/files') {
      const projectId = url.searchParams.get('project_id')
      const mimeType = url.searchParams.get('mime_type')
      const all = (options.files ?? []).filter(
        (item) =>
          (projectId === null ||
            String((item as { project_id?: number }).project_id) === projectId) &&
          (mimeType === null || (item as { mime_type?: string }).mime_type === mimeType),
      )
      const page = pageSlice(all, url)
      await route.fulfill(
        json({ files: page.items, total: page.total, limit: page.limit, offset: page.offset }),
      )
      return
    }
    const fileMatch = /^\/api\/v1\/files\/(\d+)$/.exec(url.pathname)
    if (fileMatch?.[1]) {
      const id = Number(fileMatch[1])
      await route.fulfill(
        json(
          (options.files ?? []).find((item) => (item as { id?: number }).id === id) ??
            syntheticFileDetail,
        ),
      )
      return
    }
    if (url.pathname === '/api/v1/skills') {
      const projectId = url.searchParams.get('project_id')
      const threshold = url.searchParams.get('importance_threshold')
      const all = (options.skills ?? []).filter(
        (item) =>
          (projectId === null ||
            String((item as { project_id?: number }).project_id) === projectId) &&
          (threshold === null ||
            Number((item as { importance?: number }).importance ?? 0) >= Number(threshold)),
      )
      const page = pageSlice(all, url)
      await route.fulfill(
        json({ skills: page.items, total: page.total, limit: page.limit, offset: page.offset }),
      )
      return
    }
    const skillLinksMatch = /^\/api\/v1\/skills\/(\d+)\/links$/.exec(url.pathname)
    if (skillLinksMatch?.[1]) {
      await route.fulfill(json(options.skillLinks ?? syntheticSkillLinks))
      return
    }
    const skillMatch = /^\/api\/v1\/skills\/(\d+)$/.exec(url.pathname)
    if (skillMatch?.[1]) {
      const id = Number(skillMatch[1])
      await route.fulfill(
        json(
          (options.skills ?? []).find((item) => (item as { id?: number }).id === id) ??
            syntheticSkill,
        ),
      )
      return
    }
    if (url.pathname === '/api/v1/entities') {
      const entityType = url.searchParams.get('entity_type')
      const q = url.searchParams.get('q')
      const all = (options.entities ?? [syntheticEntity])
        .filter(
          (item) =>
            entityType === null || (item as { entity_type?: string }).entity_type === entityType,
        )
        .filter((item) => {
          if (q === null) return true
          const needle = q.toLowerCase()
          const record = item as { name?: string; aka?: string[] }
          const name = record.name ?? ''
          const aliases = (record.aka ?? []).join('\n')
          const haystack = `${name}\n${aliases}`.toLowerCase()
          return haystack.includes(needle)
        })
        .sort(
          (left, right) =>
            String((right as { created_at?: string }).created_at ?? '').localeCompare(
              String((left as { created_at?: string }).created_at ?? ''),
            ) || Number((right as { id?: number }).id) - Number((left as { id?: number }).id),
        )
      const limit = Number(url.searchParams.get('limit') ?? 20)
      const offset = Number(url.searchParams.get('offset') ?? 0)
      const entities = all.slice(offset, offset + limit)
      await route.fulfill(json({ entities, total: all.length, limit, offset }))
      return
    }
    const entityMemoriesMatch = /^\/api\/v1\/entities\/(\d+)\/memories$/.exec(url.pathname)
    if (entityMemoriesMatch?.[1]) {
      await route.fulfill(json(options.entityMemories ?? syntheticEntityMemories))
      return
    }
    const entityRelationshipsMatch = /^\/api\/v1\/entities\/(\d+)\/relationships$/.exec(
      url.pathname,
    )
    if (entityRelationshipsMatch?.[1]) {
      await route.fulfill(json(options.entityRelationships ?? syntheticEntityRelationships))
      return
    }
    const entityMatch = /^\/api\/v1\/entities\/(\d+)$/.exec(url.pathname)
    if (entityMatch?.[1]) {
      const id = Number(entityMatch[1])
      await route.fulfill(
        json(
          (options.entities ?? [syntheticEntity]).find(
            (item) => (item as { id?: number }).id === id,
          ) ?? syntheticEntity,
        ),
      )
      return
    }
    if (url.pathname === '/api/v1/graph/subgraph') {
      const centre =
        url.searchParams.get('center_node_id') ?? url.searchParams.get('node_id') ?? 'memory_1'
      const centreType = centre.startsWith('code_artifact_')
        ? 'code_artifact'
        : (centre.split('_')[0] ?? 'memory')
      await route.fulfill(
        json({
          nodes: [{ id: centre, type: centreType, label: centre, depth: 0, data: {} }],
          edges: [],
          meta: {
            center_node_id: centre,
            depth: 1,
            node_types: [centreType],
            max_nodes: 100,
            edge_count: 0,
            truncated: false,
          },
        }),
      )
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
    await route.fulfill(json({ error: 'Unexpected test request' }, 500))
  })
  return requests
}

/** Open the browser Filters popover when the bar folded its controls. */
async function openFiltersIfPresent(page: Page) {
  const filters = page.getByRole('button', { name: 'Filters' })
  if (!(await filters.isVisible().catch(() => false))) return
  if ((await filters.getAttribute('aria-expanded')) === 'true') return
  await filters.click()
}

const syntheticMemory = {
  id: 901,
  title: 'Synthetic dashboard memory',
  content: 'Synthetic dashboard content.',
  importance: 7,
  tags: ['fixture'],
  project_ids: [1],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

const syntheticEvent = {
  id: 77,
  entity_type: 'memory',
  entity_id: 901,
  action: 'updated',
  changes: null,
  snapshot: { id: 901, title: 'Historical title' },
  actor: 'user',
  actor_id: null,
  metadata: null,
  created_at: '2026-01-03T00:00:00Z',
}

test('dashboard address lands on the graph with status folded in', async ({ page }) => {
  const requests = await installBaseApi(page, {
    memories: [syntheticMemory],
    activity: [syntheticEvent],
  })

  await page.goto('/#/dashboard')

  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.getByText('Connected').first()).toBeVisible()
  const moreMenuButton = page.getByRole('button', { name: 'More actions' })
  if (await moreMenuButton.isVisible().catch(() => false)) {
    const stripMenu = page.getByRole('menu')
    if (!(await stripMenu.isVisible().catch(() => false))) await moreMenuButton.click()
  }
  await expect(page.getByText(/^\d[\d,]* nodes$/)).toBeVisible()
  await expect.poll(() => requests.some((url) => url.pathname === '/api/v1/graph')).toBe(true)
})

test('projects uses bounded server pages and preserves page context', async ({ page }) => {
  const projects = Array.from({ length: 45 }, (_, index) => ({
    ...syntheticProject,
    id: index + 1,
    name: `Synthetic paged project ${index + 1}`,
    status: index < 30 ? 'active' : 'archived',
  }))
  await installBaseApi(page, { projects })
  await page.route('**/api/v1/projects?**', async (route) => {
    const url = new URL(route.request().url())
    const limit = Number(url.searchParams.get('limit') ?? 20)
    const offset = Number(url.searchParams.get('offset') ?? 0)
    const status = url.searchParams.get('status')
    const filtered = status === null ? projects : projects.filter((item) => item.status === status)
    await route.fulfill(
      json({
        projects: filtered.slice(offset, offset + limit),
        total: filtered.length,
        limit,
        offset,
      }),
    )
  })

  const initialRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return (
      url.pathname === '/api/v1/projects' &&
      url.searchParams.get('limit') === '20' &&
      url.searchParams.get('offset') === '0'
    )
  })
  await page.goto('/#/graph?browser=projects')
  await initialRequestPromise
  await expect(page.getByRole('link', { name: /Synthetic paged project 1\b/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Synthetic paged project 21\b/ })).toHaveCount(0)
  await expect(page.getByText('Page 1 of 3')).toBeVisible()
  await expect(page.getByText(/Showing 1–20 of 45/)).toBeVisible()

  const pageTwoRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return (
      url.pathname === '/api/v1/projects' &&
      url.searchParams.get('limit') === '20' &&
      url.searchParams.get('offset') === '20'
    )
  })
  await page.getByRole('link', { name: 'Page 2' }).click()
  await pageTwoRequestPromise
  await expect(page).toHaveURL(/#\/graph\?page=2&browser=projects$/)
  await expect(page.getByRole('link', { name: /Synthetic paged project 21\b/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Synthetic paged project 1\b/ })).toHaveCount(0)

  await page.getByRole('link', { name: /Synthetic paged project 21\b/ }).click()
  await expect(page).toHaveURL(/#\/graph\?page=2&browser=projects&browserId=21$/)
  await expect(page.getByRole('heading', { name: 'Synthetic paged project 21' })).toBeVisible()
  await page.getByRole('button', { name: /^(Back to|Close detail)/ }).click()
  await expect(page.getByRole('link', { name: /Synthetic paged project 21\b/ })).toBeVisible()

  const filterRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return (
      url.pathname === '/api/v1/projects' &&
      url.searchParams.get('status') === 'active' &&
      url.searchParams.get('offset') === '0'
    )
  })
  await page.getByRole('combobox', { name: 'Status filter' }).selectOption('active')
  await filterRequestPromise
  await expect(page).toHaveURL(/#\/graph\?browser=projects&projectStatus=active$/)
  await expect(page.getByText('Page 1 of 2')).toBeVisible()
})

test('every resource list pages with totals, filters, history and out-of-range recovery', async ({
  page,
}) => {
  test.setTimeout(240_000)
  const timestamp = '2026-01-01T00:00:00Z'
  const base = {
    description: 'Synthetic summary',
    tags: [],
    created_at: timestamp,
    updated_at: timestamp,
  }
  const ids = Array.from({ length: 45 }, (_, index) => 45 - index)
  const projectRecords = ids.map((id) => ({
    ...base,
    id,
    name: `Synthetic paged project ${id}`,
    project_type: 'development',
    status: 'active',
    repo_name: null,
    memory_count: 0,
  }))
  const planRecords = ids.map((id) => ({
    ...base,
    id,
    title: `Synthetic paged plan ${id}`,
    project_id: 1,
    status: 'active',
    task_count: 0,
  }))
  const documentRecords = ids.map((id) => ({
    ...base,
    id,
    title: `Synthetic paged document ${id}`,
    document_type: 'text',
    filename: `synthetic-paged-document-${id}.txt`,
    size_bytes: 10,
    project_id: 1,
  }))
  const codeRecords = ids.map((id) => ({
    ...base,
    id,
    title: `Synthetic paged code ${id}`,
    language: 'typescript',
    project_id: 1,
  }))
  const fileRecords = ids.map((id) => ({
    ...base,
    id,
    filename: `synthetic-paged-file-${id}.txt`,
    mime_type: 'text/plain',
    size_bytes: 10,
    project_id: 1,
  }))
  const skillRecords = ids.map((id) => ({
    ...base,
    id,
    name: `Synthetic paged skill ${id}`,
    importance: 5,
    project_id: 1,
  }))
  const capabilities = {
    schema_version: 1,
    capabilities: { planning: true, skills: true, files: true, activity_stream: false },
  }

  const cases = [
    {
      screen: 'projects',
      label: 'Projects',
      segment: 'projects',
      optionKey: 'projects' as const,
      resource: 'projects',
      records: projectRecords,
      firstTitle: 'Synthetic paged project 25',
      backLink: 'Back to list',
      filterLabel: 'Status filter',
      filterParam: ['projectStatus', 'active'] as const,
      applyFilter: async (target: Page) => {
        await target.getByLabel('Status filter').selectOption('active')
      },
    },
    {
      screen: 'plans',
      label: 'Plans',
      segment: 'plans',
      optionKey: 'plans' as const,
      resource: 'plans',
      records: planRecords,
      firstTitle: 'Synthetic paged plan 25',
      backLink: 'Back to plans',
      filterLabel: 'Plan status filter',
      filterParam: ['planStatus', 'active'] as const,
      applyFilter: async (target: Page) => {
        await target.getByLabel('Plan status filter').selectOption('active')
      },
    },
    {
      screen: 'documents',
      label: 'Documents',
      segment: 'documents',
      optionKey: 'documents' as const,
      resource: 'documents',
      records: documentRecords,
      firstTitle: 'Synthetic paged document 25',
      backLink: 'Back to list',
      filterLabel: 'Document type filter',
      filterParam: ['documentType', 'text'] as const,
      applyFilter: async (target: Page) => {
        await target.getByRole('textbox', { name: 'Document type filter' }).fill('text')
        await target.getByRole('button', { name: 'Apply document type filter' }).click()
      },
    },
    {
      screen: 'code',
      label: 'Code artifacts',
      segment: 'code',
      optionKey: 'codeArtifacts' as const,
      resource: 'code-artifacts',
      records: codeRecords,
      firstTitle: 'Synthetic paged code 25',
      backLink: 'Back to list',
      filterLabel: 'Language filter',
      filterParam: ['language', 'typescript'] as const,
      applyFilter: async (target: Page) => {
        await target.getByRole('textbox', { name: 'Language filter' }).fill('typescript')
        await target.getByRole('button', { name: 'Apply language filter' }).click()
      },
    },
    {
      screen: 'files',
      label: 'Files',
      segment: 'files',
      optionKey: 'files' as const,
      resource: 'files',
      records: fileRecords,
      firstTitle: 'synthetic-paged-file-25.txt',
      backLink: 'Back to list',
      filterLabel: 'MIME type filter',
      filterParam: ['mime', 'text/plain'] as const,
      applyFilter: async (target: Page) => {
        await target.getByRole('textbox', { name: 'MIME type filter' }).fill('text/plain')
        await target.getByRole('button', { name: 'Apply MIME filter' }).click()
      },
    },
    {
      screen: 'skills',
      label: 'Skills',
      segment: 'skills',
      optionKey: 'skills' as const,
      resource: 'skills',
      records: skillRecords,
      firstTitle: 'Synthetic paged skill 25',
      backLink: 'Back to list',
      filterLabel: 'Minimum importance',
      filterParam: ['importance', '5'] as const,
      applyFilter: async (target: Page) => {
        await target.getByLabel('Minimum importance').selectOption('5')
      },
    },
  ]

  for (const testCase of cases) {
    const target = await page.context().newPage()
    try {
      const requests = await installBaseApi(target, {
        capabilities,
        projects: testCase.optionKey === 'projects' ? projectRecords : [syntheticProject],
        plans: testCase.optionKey === 'plans' ? planRecords : [],
        documents: testCase.optionKey === 'documents' ? documentRecords : [],
        codeArtifacts: testCase.optionKey === 'codeArtifacts' ? codeRecords : [],
        files: testCase.optionKey === 'files' ? fileRecords : [],
        skills: testCase.optionKey === 'skills' ? skillRecords : [],
      })
      const list = target.getByRole('list', { name: testCase.label, exact: true })

      await target.goto(`/#/graph?browser=${testCase.screen}&page=2`)
      await expect(list.getByRole('link')).toHaveCount(20)
      await expect(list.getByRole('link').first()).toContainText(testCase.firstTitle)
      await expect(target.getByText('Page 2 of 3')).toBeVisible()
      await expect(target.getByText('Showing 21–40 of 45')).toBeVisible()
      const pageTwoRequest = requests
        .filter((url) => url.pathname === `/api/v1/${testCase.resource}`)
        .at(-1)
      expect(pageTwoRequest?.searchParams.get('offset')).toBe('20')
      expect(pageTwoRequest?.searchParams.get('limit')).toBe('20')

      await list.getByRole('link').first().click()
      if (testCase.screen === 'plans') {
        // Plans select in place like every other collection: the
        // address keeps the list context, and closing the detail
        // returns to the same page.
        await expect(target).toHaveURL(
          /#\/graph\?(?=.*\bbrowser=plans\b)(?=.*\bpage=2\b)(?=.*\bbrowserId=25\b)/,
        )
        await expect(target.getByRole('heading', { name: testCase.firstTitle })).toBeVisible()
        await target.getByRole('button', { name: /^(Back to|Close detail)/ }).click()
        await expect(target).toHaveURL(
          /#\/graph\?(?=.*\bbrowser=plans\b)(?=.*\bpage=2\b)(?!.*browserId=)/,
        )
      } else {
        await expect(target).toHaveURL(
          new RegExp(`#/graph\\?page=2&browser=${testCase.screen}&browserId=\\d+$`),
        )
        await expect(target.getByRole('heading', { name: testCase.firstTitle })).toBeVisible()
        await target.getByRole('button', { name: /^(Back to|Close detail)/ }).click()
      }
      await expect(list.getByRole('link')).toHaveCount(20)
      await expect(list.getByRole('link').first()).toContainText(testCase.firstTitle)

      const reloadRequest = target.waitForRequest((request) => {
        const url = new URL(request.url())
        return (
          url.pathname === `/api/v1/${testCase.resource}` && url.searchParams.get('offset') === '20'
        )
      })
      await target.reload()
      await reloadRequest
      await expect(list.getByRole('link')).toHaveCount(20)

      const filterRequest = target.waitForRequest((request) => {
        const url = new URL(request.url())
        return (
          url.pathname === `/api/v1/${testCase.resource}` &&
          url.searchParams.get('offset') === '0' &&
          url.searchParams.get('limit') === '20'
        )
      })
      await openFiltersIfPresent(target)
      await testCase.applyFilter(target)
      await filterRequest
      await expect(target.getByText('Page 1 of 3')).toBeVisible()
      await expect(list.getByRole('link')).toHaveCount(20)
      const filteredQuery = new URLSearchParams(target.url().split('?')[1])
      expect(filteredQuery.get(testCase.filterParam[0])).toBe(testCase.filterParam[1])
      expect(filteredQuery.has('page')).toBe(false)

      await target.goto(`/#/graph?browser=${testCase.screen}&page=9`)
      await expect(target.getByText('Page 9 is outside the available range (1–3).')).toBeVisible()
      await expect(list).toHaveCount(0)
      const lastPageRequest = target.waitForRequest((request) => {
        const url = new URL(request.url())
        return (
          url.pathname === `/api/v1/${testCase.resource}` && url.searchParams.get('offset') === '40'
        )
      })
      await target.getByRole('link', { name: 'Last page (3)' }).click()
      await lastPageRequest
      await expect(list.getByRole('link')).toHaveCount(5)
      await expect(target.getByText('Showing 41–45 of 45')).toBeVisible()
    } finally {
      await target.close()
    }
  }
})

test('projects supports filters, detail and project memory link', async ({ page }) => {
  const requests = await installBaseApi(page, { projects: [syntheticProject] })

  await page.goto('/#/graph?browser=projects')
  await expect(
    page
      .getByRole('complementary', { name: 'Collections dock' })
      .getByText('Projects', { exact: true })
      .first(),
  ).toBeVisible()
  await page.getByRole('link', { name: /Synthetic project/ }).click()

  await expect(page.getByText('Synthetic project description.').first()).toBeVisible()
  await expect(page.getByText('Synthetic project notes.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Synthetic project' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open in Projects' })).toHaveAttribute(
    'href',
    '#/graph?node=project_1&browser=projects',
  )

  await page.getByRole('button', { name: /^(Back to|Close detail)/ }).click()
  const statusRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/projects' && url.searchParams.get('status') === 'active'
  })
  await page.getByRole('combobox', { name: 'Status filter' }).selectOption('active')
  const statusRequest = await statusRequestPromise
  await expect(page).toHaveURL(/#\/graph\?browser=projects&projectStatus=active$/)
  expect(new URL(statusRequest.url()).searchParams.get('status')).toBe('active')

  await openFiltersIfPresent(page)
  await page.getByRole('textbox', { name: 'Repository filter' }).fill('synthetic/repo')
  const repoRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return (
      url.pathname === '/api/v1/projects' && url.searchParams.get('repo_name') === 'synthetic/repo'
    )
  })
  await page.getByRole('button', { name: 'Apply repository filter' }).click()
  const repoRequest = await repoRequestPromise
  await expect(page).toHaveURL(
    /#\/graph\?browser=projects&projectStatus=active&projectRepo=synthetic%2Frepo$/,
  )
  expect(new URL(repoRequest.url()).searchParams.get('repo_name')).toBe('synthetic/repo')
  expect(requests.some((url) => url.pathname === '/api/v1/documents')).toBe(false)
})

test('plans filters open an active plan board and return with filters', async ({ page }) => {
  const requests = await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [syntheticTaskSummary, syntheticTaskAllSummary],
    taskDetails: [syntheticTaskDetail, syntheticTaskAllDetail, syntheticWrongPlanTask],
  })

  await page.goto('/#/graph?browser=plans')
  await expect(
    page
      .getByRole('complementary', { name: 'Collections dock' })
      .getByText('Plans', { exact: true })
      .first(),
  ).toBeVisible()
  const statusRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/plans' && url.searchParams.get('status') === 'active'
  })
  await page.getByLabel('Plan status filter').selectOption('active')
  const statusRequest = await statusRequestPromise
  await expect(page).toHaveURL(/#\/graph\?browser=plans&planStatus=active$/)
  expect(new URL(statusRequest.url()).searchParams.get('status')).toBe('active')

  const projectRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/plans' && url.searchParams.get('project_id') === '1'
  })
  await page.getByLabel('Project filter', { exact: true }).selectOption('1')
  const projectRequest = await projectRequestPromise
  await expect(page).toHaveURL(/#\/graph\?project=1&browser=plans&planStatus=active$/)
  expect(new URL(projectRequest.url()).searchParams.get('project_id')).toBe('1')

  await page.getByRole('link', { name: /Synthetic plan/ }).click()
  await expect(page).toHaveURL(
    /#\/graph\?(?=.*\bproject=1\b)(?=.*\bbrowser=plans\b)(?=.*\bbrowserId=55\b)(?=.*\bplanStatus=active\b)/,
  )
  const header = page.locator('[data-plan-header]')
  await expect(header.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
  await expect(header.getByText('Synthetic plan goal.')).toBeVisible()
  await header.getByText('Plan context and metadata').click()
  await expect(header.getByText('Synthetic plan context.')).toBeVisible()

  console.log('S1')
  await page.getByRole('button', { name: 'Open task board' }).click()
  console.log('S4')
  await page.getByRole('button', { name: /Synthetic task/ }).click()
  const detail = page.locator('[data-task-detail]')
  await expect(detail.getByText('Synthetic task description.')).toBeVisible()
  await expect(detail.getByText('Synthetic criterion one')).toBeVisible()
  await expect(detail.getByText('Synthetic criterion two')).toBeVisible()
  await expect(detail.getByText('1/2 met')).toBeVisible()
  await expect(page).toHaveURL(
    /#\/graph\?(?=.*\bproject=1\b)(?=.*\bbrowser=plans\b)(?=.*\bbrowserId=66\b)(?=.*\bplanStatus=active\b)/,
  )

  const taskLists = requests.filter((url) => url.pathname === '/api/v1/tasks')
  expect(taskLists.length).toBeGreaterThanOrEqual(1)
  expect(taskLists.at(-1)?.searchParams.get('plan_id')).toBe('55')
  expect(requests.filter((url) => url.pathname === '/api/v1/tasks/66')).toHaveLength(1)

  console.log('S5')
  await page.getByRole('button', { name: 'Back to plan' }).click()
  await page.getByRole('button', { name: /Synthetic all-met task/ }).click()
  await expect(detail.getByText('2/2 met')).toBeVisible()
  await expect(page).toHaveURL(
    /#\/graph\?(?=.*\bproject=1\b)(?=.*\bbrowser=plans\b)(?=.*\bbrowserId=67\b)(?=.*\bplanStatus=active\b)/,
  )

  await page.getByRole('button', { name: 'Back to plan' }).click()
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
  await page.getByRole('button', { name: /^(Back to|Close detail)/ }).click()
  await expect(page).toHaveURL(
    /#\/graph\?(?=.*\bproject=1\b)(?=.*\bbrowser=plans\b)(?!.*browserId=)(?=.*\bplanStatus=active\b)/,
  )
  await expect(
    page
      .getByRole('complementary', { name: 'Collections dock' })
      .getByText('Plans', { exact: true })
      .first(),
  ).toBeVisible()
  await expect(page.getByLabel('Project filter', { exact: true })).toHaveValue('1')
  await expect(page.getByLabel('Plan status filter')).toHaveValue('active')
  await expect(page.getByRole('link', { name: /Synthetic plan/ })).toBeVisible()
})

test('plan board shows five states, blocked badge and summary cards only', async ({ page }) => {
  const stateTasks = [
    {
      ...syntheticTaskSummary,
      id: 201,
      title: 'Synthetic to do task',
      state: 'todo',
      priority: 'P0',
      blocked: true,
    },
    { ...syntheticTaskSummary, id: 202, title: 'Synthetic doing task', state: 'doing' },
    { ...syntheticTaskSummary, id: 203, title: 'Synthetic waiting task', state: 'waiting' },
    { ...syntheticTaskSummary, id: 204, title: 'Synthetic done task', state: 'done' },
    { ...syntheticTaskSummary, id: 205, title: 'Synthetic cancelled task', state: 'cancelled' },
  ]
  const requests = await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: stateTasks,
    taskDetails: stateTasks.map((task) => ({
      ...syntheticTaskDetail,
      id: task.id,
      title: task.title,
      state: task.state,
    })),
  })

  await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55&project=1&planStatus=active')
  const header = page.locator('[data-plan-header]')
  await expect(header.getByRole('heading', { name: 'Synthetic plan', level: 2 })).toBeVisible()
  await expect(header.getByText('Synthetic plan goal.')).toBeVisible()
  await expect(header.getByRole('link', { name: 'Synthetic project', exact: true })).toBeVisible()
  await expect(header.getByText('active', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^(Back to|Close detail)/ })).toBeVisible()
  // One left surface: the plans browser is not mounted behind the detail.
  await expect(
    page
      .getByRole('complementary', { name: 'Collections dock' })
      .getByText('Plans', { exact: true }),
  ).toHaveCount(0)

  await page.getByRole('button', { name: 'Open task board' }).click()
  const states = [
    ['To do', 'Synthetic to do task'],
    ['Doing', 'Synthetic doing task'],
    ['Waiting', 'Synthetic waiting task'],
    ['Done', 'Synthetic done task'],
    ['Cancelled', 'Synthetic cancelled task'],
  ] as const
  for (const [column, title] of states) {
    const region = page.getByRole('region', { name: column, exact: true })
    await expect(region).toBeVisible()
    await expect(region.getByText('1 task', { exact: true })).toBeVisible()
    await expect(region.getByRole('button', { name: new RegExp(title) })).toBeVisible()
  }

  const todo = page.getByRole('region', { name: 'To do', exact: true })
  const todoCard = todo.getByRole('button', { name: /Synthetic to do task/ })
  await expect(todoCard.getByText('Blocked', { exact: true })).toBeVisible()
  await expect(todoCard.getByText('Priority P0', { exact: true })).toBeVisible()
  await expect(todoCard.getByText('Agent synthetic-agent', { exact: true })).toBeVisible()
  await expect(todoCard.getByText('1/2 criteria', { exact: true })).toBeVisible()

  expect(requests.filter((url) => url.pathname === '/api/v1/plans')).toHaveLength(0)
  expect(requests.filter((url) => url.pathname === '/api/v1/projects')).toHaveLength(0)
  expect(requests.filter((url) => url.pathname === '/api/v1/projects/1')).toHaveLength(1)
  expect(requests.filter((url) => url.pathname === '/api/v1/tasks')).toHaveLength(1)
  expect(requests.filter((url) => /^\/api\/v1\/tasks\/\d+$/.test(url.pathname))).toHaveLength(0)
  expect(
    new URL(requests.find((url) => url.pathname === '/api/v1/tasks')?.href ?? '').searchParams.get(
      'plan_id',
    ),
  ).toBe('55')
  await expect(page.locator('[data-task-detail]')).toHaveCount(0)
})

test('plan board preserves backend task order within a state', async ({ page }) => {
  const first = { ...syntheticTaskSummary, id: 211, title: 'First ordered task', state: 'doing' }
  const second = { ...syntheticTaskSummary, id: 212, title: 'Second ordered task', state: 'doing' }
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [first, second],
  })

  await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55')
  await page.getByRole('button', { name: 'Open task board' }).click()
  const doing = page.getByRole('region', { name: 'Doing', exact: true })
  await expect(doing.getByText('2 tasks', { exact: true })).toBeVisible()
  const cards = doing.locator('[data-task-id]')
  await expect(cards).toHaveCount(2)
  await expect(cards.nth(0)).toContainText('First ordered task')
  await expect(cards.nth(1)).toContainText('Second ordered task')
})

test('plan board loads detail only on selection and keeps filters when closing', async ({
  page,
}) => {
  const requests = await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [syntheticTaskSummary, syntheticTaskAllSummary],
    taskDetails: [syntheticTaskDetail, syntheticTaskAllDetail],
  })

  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto('/#/graph?browser=plans&project=1&planStatus=active')
  // The board lives in the left column now; widen it so the panes
  // have the same room the standalone board had.
  await page.getByRole('separator', { name: 'Resize collections column' }).press('End')
  const planRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/plans/55'
  })
  await page.getByRole('link', { name: /Synthetic plan/ }).click()
  await planRequestPromise
  await page.getByRole('button', { name: 'Open task board' }).click()
  await expect(page.getByRole('region', { name: 'Doing', exact: true })).toBeVisible()
  expect(requests.filter((url) => /^\/api\/v1\/tasks\/\d+$/.test(url.pathname))).toHaveLength(0)

  const detailRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/tasks/66'
  })
  await page.getByRole('button', { name: /Synthetic task/ }).click()
  await detailRequestPromise
  const detail = page.locator('[data-task-detail]')
  await expect(detail.getByText('Synthetic task description.')).toBeVisible()
  await expect(detail.getByText('Synthetic criterion one')).toBeVisible()
  await expect(detail.getByText('Synthetic criterion two')).toBeVisible()
  await expect(detail.getByText('1/2 met')).toBeVisible()
  await expect(detail.getByText('#65')).toBeVisible()
  await expect(detail.locator('a', { hasText: '#65' })).toHaveCount(0)
  await expect(page).toHaveURL(
    /#\/graph\?(?=.*\bproject=1\b)(?=.*\bbrowser=plans\b)(?=.*\bbrowserId=66\b)(?=.*\bplanStatus=active\b)/,
  )
  expect(requests.filter((url) => url.pathname === '/api/v1/tasks/67')).toHaveLength(0)

  await page.reload()
  // Selection is in the address (browserId=66): reload restores the task
  // detail, and Back returns to the plan.
  await expect(
    page.locator('[data-task-detail]').getByText('Synthetic task description.'),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Back to plan' }).click()
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
  // The board address (board=55) survives the reload and the return
  // to the plan, so it is already open beside the plan detail.
  await expect(page.getByRole('region', { name: 'Doing', exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Synthetic task/ }).click()
  await expect(
    page.locator('[data-task-detail]').getByText('Synthetic task description.'),
  ).toBeVisible()
  await expect(page).toHaveURL(
    /#\/graph\?(?=.*\bproject=1\b)(?=.*\bbrowser=plans\b)(?=.*\bbrowserId=66\b)(?=.*\bplanStatus=active\b)/,
  )

  const handle = page.getByRole('separator', { name: 'Resize collections column' })
  await expect(handle).toBeVisible()
  expect(await handle.getAttribute('aria-controls')).toBe('collections-column')
  expect(Number(await handle.getAttribute('aria-valuenow'))).toBeGreaterThan(0)
  const fillsColumn = async (): Promise<boolean> => {
    const box = await detail.boundingBox()
    const parentWidth = await detail.evaluate((el) => el.parentElement?.clientWidth ?? 0)
    return box !== null && Math.abs(box.width - parentWidth) <= 1
  }
  const requestsBeforeResize = requests.length
  const before = await detail.boundingBox()
  const handleBox = await handle.boundingBox()
  if (!before || !handleBox) throw new Error('Missing task resize geometry')
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + 80)
  await page.mouse.down()
  await page.mouse.move(handleBox.x - 80, handleBox.y + 80, { steps: 8 })
  await page.mouse.up()
  // Dragging the collections handle left narrowed the detail surface
  // (it starts at the 40% cap, so only shrinkage is available).
  await expect.poll(async () => (await detail.boundingBox())?.width ?? 0).toBeLessThan(before.width)

  const minWidth = Number(await handle.getAttribute('aria-valuemin'))
  await handle.press('Home')
  await expect.poll(async () => Number(await handle.getAttribute('aria-valuenow'))).toBe(minWidth)
  await expect.poll(fillsColumn).toBe(true)
  const atMin = await detail.boundingBox()
  if (!atMin) throw new Error('Missing minimum task detail width')
  expect(atMin.width).toBeLessThanOrEqual(minWidth + 1)

  const maxWidth = Number(await handle.getAttribute('aria-valuemax'))
  await handle.press('End')
  await expect.poll(async () => Number(await handle.getAttribute('aria-valuenow'))).toBe(maxWidth)
  await expect.poll(fillsColumn).toBe(true)
  const atMax = await detail.boundingBox()
  if (!atMax) throw new Error('Missing maximum task detail width')
  expect(atMax.width).toBeLessThanOrEqual(maxWidth + 1)

  // The board lives in the plan detail: returning to the plan
  // restores it (task detail replaces it while a task is open).
  expect(requests.length).toBe(requestsBeforeResize)
  await page.getByRole('button', { name: 'Back to plan' }).click()
  await expect(page.locator('[data-task-detail]')).toHaveCount(0)
  await expect(page.locator('[data-plan-board]')).toBeVisible()
  await expect(
    page
      .getByRole('region', { name: 'Doing', exact: true })
      .getByRole('button', { name: /Synthetic task/ }),
  ).toBeVisible()

  await page.getByRole('button', { name: /Synthetic task/ }).click()
  await expect(page.locator('[data-task-detail]')).toBeVisible()
  await expect(page.getByText('Synthetic task description.')).toBeVisible()
  await page.getByRole('button', { name: 'Back to plan' }).click()
  await expect(page).toHaveURL(
    /#\/graph\?(?=.*\bproject=1\b)(?=.*\bbrowser=plans\b)(?=.*\bbrowserId=55\b)(?=.*\bplanStatus=active\b)/,
  )
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
  await expect(page.locator('[data-task-detail]')).toHaveCount(0)

  await page.getByRole('button', { name: /^(Back to|Close detail)/ }).click()
  await expect(page).toHaveURL(
    /#\/graph\?(?=.*\bproject=1\b)(?=.*\bbrowser=plans\b)(?!.*browserId=)(?=.*\bplanStatus=active\b)/,
  )
  await expect(page.getByLabel('Project filter', { exact: true })).toHaveValue('1')
  await expect(page.getByLabel('Plan status filter')).toHaveValue('active')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/graph?node=task_66&browser=plans&browserId=55&board=55')
  const mobileDetail = page.locator('[data-task-detail]')
  await expect(mobileDetail.getByText('Synthetic task description.')).toBeVisible()
  await expect(page.locator('#collections-column [data-task-detail]')).toBeVisible()
  await expect(page.getByRole('separator', { name: 'Resize collections column' })).toBeHidden()
  const mobileBox = await mobileDetail.boundingBox()
  if (!mobileBox) throw new Error('Missing mobile task detail')
  expect(mobileBox.width).toBeLessThanOrEqual(390)
  let overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(1)

  await page.getByRole('button', { name: 'Back to plan' }).click()
  await expect(page.locator('[data-plan-board]')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
  await expect(page).toHaveURL(/#\/graph\?node=task_66&browser=plans&browserId=55/)
  overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(1)
})

test('plan board manually refreshes plan, summaries and selected task detail', async ({ page }) => {
  const initialPlan = { ...syntheticPlan, title: 'Initial synthetic plan', goal: 'Initial goal.' }
  const refreshedPlan = {
    ...syntheticPlan,
    title: 'Refreshed synthetic plan',
    goal: 'Refreshed goal.',
  }
  const initialTask = { ...syntheticTaskSummary, title: 'Initial board task', state: 'doing' }
  const refreshedTask = {
    ...syntheticTaskSummary,
    title: 'Refreshed board task',
    state: 'done',
    criteria_met: 2,
    criteria_total: 2,
  }
  const initialDetail = { ...syntheticTaskDetail, description: 'Initial task description.' }
  const refreshedDetail = {
    ...syntheticTaskDetail,
    description: 'Refreshed task description.',
    state: 'done',
    criteria: [
      { id: 11, task_id: 66, description: 'Refreshed criterion one', met: true },
      { id: 12, task_id: 66, description: 'Refreshed criterion two', met: true },
    ],
  }
  let phase: 'initial' | 'refresh' = 'initial'
  let releaseRefresh: (() => void) | undefined
  const refreshGate = new Promise<void>((resolve) => {
    releaseRefresh = resolve
  })
  await installBaseApi(page, { projects: [syntheticProject] })
  await page.route('**/api/v1/plans/55', async (route) => {
    if (phase === 'refresh') await refreshGate
    await route.fulfill(json(phase === 'refresh' ? refreshedPlan : initialPlan))
  })
  let summaryRequests = 0
  let detailRequests = 0
  await page.route('**/api/v1/tasks**', async (route) => {
    const url = new URL(route.request().url())
    if (phase === 'refresh') await refreshGate
    if (url.pathname === '/api/v1/tasks') {
      summaryRequests += 1
      const tasks = phase === 'refresh' ? [refreshedTask] : [initialTask]
      await route.fulfill(
        json({
          tasks,
          total: tasks.length,
          limit: Number(url.searchParams.get('limit') ?? 100),
          offset: Number(url.searchParams.get('offset') ?? 0),
        }),
      )
      return
    }
    const match = /^\/api\/v1\/tasks\/(\d+)$/.exec(url.pathname)
    if (match?.[1] === '66') {
      detailRequests += 1
      await route.fulfill(json(phase === 'refresh' ? refreshedDetail : initialDetail))
      return
    }
    await route.fulfill(json({ error: 'Unexpected task request' }, 500))
  })

  await page.goto('/#/graph?node=task_66&browser=plans&browserId=55')
  await expect(page.getByText('Initial task description.')).toBeVisible()
  await page.getByRole('button', { name: 'Back to plan' }).click()
  await expect(page.getByRole('heading', { name: 'Initial synthetic plan' })).toBeVisible()
  await page.getByRole('button', { name: 'Open task board' }).click()
  await expect(page.getByText('Initial board task')).toBeVisible()

  phase = 'refresh'
  const summariesBefore = summaryRequests
  const summaryRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/tasks' && url.searchParams.get('plan_id') === '55'
  })
  await page.getByRole('button', { name: 'Refresh board' }).click()
  await expect(page.getByText('Refreshing task summaries…', { exact: true })).toBeVisible()
  releaseRefresh?.()
  await summaryRequestPromise
  await expect.poll(() => summaryRequests).toBe(summariesBefore + 1)
  await expect(
    page.getByRole('region', { name: 'Done', exact: true }).getByText('Refreshed board task'),
  ).toBeVisible()
  await expect(page.getByText('Refreshing task summaries…', { exact: true })).toHaveCount(0)

  const planRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/plans/55'
  })
  await page.getByRole('button', { name: 'Refresh plan' }).click()
  await planRequestPromise
  await expect(page.getByRole('heading', { name: 'Refreshed synthetic plan' })).toBeVisible()
  await expect(page.getByText('Refreshed goal.')).toBeVisible()

  await page.getByRole('button', { name: /Refreshed board task/ }).click()
  await expect(page.getByText('Refreshed task description.')).toBeVisible()
  await expect(page.getByText('Refreshed criterion one')).toBeVisible()
  await expect(page.getByText('2/2 met')).toBeVisible()
  // The refreshed task is fetched when opened (a board refresh may
  // also refetch it when it is the context selection).
  expect(detailRequests).toBeGreaterThanOrEqual(2)
})

test('task detail bounds match the real board width at desktop width', async ({ page }) => {
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [syntheticTaskSummary],
    taskDetails: [syntheticTaskDetail],
  })

  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto('/#/graph?node=task_66&browser=plans&browserId=55')
  const detail = page.locator('[data-task-detail]')
  const handle = page.getByRole('separator', { name: 'Resize collections column' })
  await expect(detail.locator('h3')).toHaveText('Synthetic task')

  const detailFillsColumn = async (): Promise<boolean> => {
    const box = await detail.boundingBox()
    const parentWidth = await detail.evaluate((el) => el.parentElement?.clientWidth ?? 0)
    return box !== null && Math.abs(box.width - parentWidth) <= 1
  }

  await handle.press('End')
  const maxWidth = Number(await handle.getAttribute('aria-valuemax'))
  await expect.poll(async () => Number(await handle.getAttribute('aria-valuenow'))).toBe(maxWidth)
  await expect.poll(detailFillsColumn).toBe(true)

  await handle.press('Home')
  const minWidth = Number(await handle.getAttribute('aria-valuemin'))
  await expect.poll(async () => Number(await handle.getAttribute('aria-valuenow'))).toBe(minWidth)
  await expect.poll(detailFillsColumn).toBe(true)

  const handleBox = await handle.boundingBox()
  if (!handleBox) throw new Error('Missing detail column handle')
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + 80)
  await page.mouse.down()
  await page.mouse.move(handleBox.x + 120, handleBox.y + 80, { steps: 8 })
  await page.mouse.up()
  await expect
    .poll(async () => Number(await handle.getAttribute('aria-valuenow')))
    .toBeLessThan(maxWidth)
  await expect.poll(detailFillsColumn).toBe(true)

  await page.setViewportSize({ width: 1440, height: 1000 })
  await handle.press('End')
  const maxWidth1440 = Number(await handle.getAttribute('aria-valuemax'))
  await expect
    .poll(async () => Number(await handle.getAttribute('aria-valuenow')))
    .toBe(maxWidth1440)
  await expect.poll(detailFillsColumn).toBe(true)

  const refreshTasksPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/tasks' && url.searchParams.get('plan_id') === '55'
  })
  await page.getByRole('button', { name: 'Back to plan' }).click()
  await page.getByRole('button', { name: 'Open task board' }).click()
  await page.getByRole('button', { name: 'Refresh board' }).click()
  await refreshTasksPromise
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()

  await page.setViewportSize({ width: 1024, height: 900 })
  await expect(handle).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
})

test('manual refresh keeps board, focused control, scroll and pane width', async ({ page }) => {
  let holdRefresh = false
  let failRefresh = false
  let releaseRefresh: (() => void) | undefined
  const refreshGate = new Promise<void>((resolve) => {
    releaseRefresh = resolve
  })
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [syntheticTaskSummary],
    taskDetails: [syntheticTaskDetail],
  })
  await page.route('**/api/v1/tasks**', async (route) => {
    if (holdRefresh) await refreshGate
    if (failRefresh) {
      await route.fulfill(json({ error: 'Synthetic refresh failure' }, 500))
      return
    }
    await route.fallback()
  })

  await page.setViewportSize({ width: 1024, height: 900 })
  await page.goto('/#/graph?node=task_66&browser=plans&browserId=55')
  const board = page.locator('[data-plan-board]')
  const detail = page.locator('[data-task-detail]')
  const refresh = page.getByRole('button', { name: 'Refresh board' })
  const scroll = page.locator('[data-board-scroll]')
  await expect(detail.locator('h3')).toHaveText('Synthetic task')
  await page.getByRole('button', { name: 'Back to plan' }).click()
  await page.getByRole('button', { name: 'Open task board' }).click()
  await expect(board).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
  await scroll.evaluate((element) => {
    element.scrollLeft = 120
  })
  await refresh.focus()
  await expect(refresh).toBeFocused()

  holdRefresh = true
  const tasksRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/tasks' && url.searchParams.get('plan_id') === '55'
  })
  await refresh.click()
  await tasksRequestPromise
  await expect(page.getByText('Refreshing task summaries…', { exact: true })).toBeVisible()
  await expect(board).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
  await expect(refresh).toBeFocused()
  expect(await scroll.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)

  holdRefresh = false
  releaseRefresh?.()
  await expect(page.getByText('Refreshing task summaries…', { exact: true })).toHaveCount(0)
  await expect(refresh).toBeFocused()
  await expect(board).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
  expect(await scroll.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)

  failRefresh = true
  const failedRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/tasks' && url.searchParams.get('plan_id') === '55'
  })
  await refresh.click()
  await failedRequestPromise
  const boardAlert = page.locator('[data-plan-board]').getByRole('alert')
  await expect(boardAlert).toContainText('Could not refresh tasks')
  await expect(page.getByText(/Showing previous task summaries/)).toBeVisible()
  await expect(board).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
  await expect(refresh).toBeFocused()

  failRefresh = false
  const retryRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/tasks' && url.searchParams.get('plan_id') === '55'
  })
  console.log('S2')
  await page.getByRole('button', { name: 'Back to plans browser' }).click()
  console.log('S3')
  await page.getByRole('button', { name: 'Toggle Plans panel' }).click()
  await boardAlert.getByRole('button', { name: 'Retry' }).click()
  await retryRequestPromise
  await expect(page.locator('[data-plan-board]').getByRole('alert')).toHaveCount(0)
  await expect(board).toBeVisible()
  await page.getByRole('button', { name: /Synthetic task/ }).click()
  await expect(detail.locator('h3')).toHaveText('Synthetic task')
})

test('mobile task deep link focuses detail when plan data arrives', async ({ page }) => {
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [syntheticTaskSummary],
    taskDetails: [syntheticTaskDetail],
  })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/graph?node=task_66&browser=plans&browserId=55')
  const detail = page.locator('[data-task-detail]')
  await expect(detail.getByText('Synthetic task description.')).toBeVisible()
  await expect(page.locator('#collections-column [data-task-detail]')).toBeVisible()
  await expect(detail).toBeFocused()
  await expect(page.getByRole('button', { name: 'Back to plan' })).toBeVisible()

  const refresh = page.getByRole('button', { name: 'Refresh task' })
  const refreshRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/tasks/66'
  })
  await refresh.focus()
  await expect(refresh).toBeFocused()
  await refresh.click()
  await refreshRequestPromise
  await expect(refresh).toBeFocused()
  await expect(detail).not.toBeFocused()
  await expect(detail.getByText('Synthetic task description.')).toBeVisible()
})

test('retained board data is scoped to the current plan', async ({ page }) => {
  let releaseSecond: (() => void) | undefined
  const secondGate = new Promise<void>((resolve) => {
    releaseSecond = resolve
  })
  const firstPlan = { ...syntheticPlan, id: 55, title: 'First retained plan' }
  const secondPlan = { ...syntheticPlan, id: 56, title: 'Second retained plan' }
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [firstPlan, secondPlan],
    taskSummaries: [],
  })
  await page.route('**/api/v1/plans/56', async (route) => {
    await secondGate
    await route.fulfill(json(secondPlan))
  })

  await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55')
  await expect(page.getByRole('heading', { name: 'First retained plan' })).toBeVisible()
  await page.goto('/#/graph?node=plan_56&browser=plans&browserId=56')
  await expect(page.getByText('Loading plan…')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'First retained plan' })).toHaveCount(0)
  await expect(page.locator('[data-plan-board]')).toHaveCount(0)

  releaseSecond?.()
  await expect(page.getByRole('heading', { name: 'Second retained plan' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'First retained plan' })).toHaveCount(0)
})

test('task detail bounds observe the layout after initial plan error recovery', async ({
  page,
}) => {
  let failPlan = true
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [syntheticTaskSummary],
    taskDetails: [syntheticTaskDetail],
  })
  await page.route('**/api/v1/plans/55', async (route) => {
    if (failPlan) {
      await route.fulfill(json({ error: 'Synthetic initial plan failure' }, 500))
      return
    }
    await route.fallback()
  })

  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto('/#/graph?node=task_66&browser=plans&browserId=55')
  await expect(page.getByText('Synthetic task description.')).toBeVisible()
  await page.getByRole('button', { name: 'Back to plan' }).click()
  const alert = page.locator('#collections-column').getByRole('alert')
  await expect(alert).toContainText('Could not load plan')
  failPlan = false
  const planRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/plans/55'
  })
  await alert.getByRole('button', { name: 'Retry' }).click()
  await planRequestPromise
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()

  await page.getByRole('button', { name: 'Open task board' }).click()
  await page.getByRole('button', { name: /Synthetic task/ }).click()
  const detail = page.locator('[data-task-detail]')
  await expect(detail.locator('h3')).toHaveText('Synthetic task')
  const handle = page.getByRole('separator', { name: 'Resize collections column' })
  await handle.press('End')
  const maxWidth = Number(await handle.getAttribute('aria-valuemax'))
  await expect.poll(async () => Number(await handle.getAttribute('aria-valuenow'))).toBe(maxWidth)
  const fillsColumn = async (): Promise<boolean> => {
    const box = await detail.boundingBox()
    const parentWidth = await detail.evaluate((el) => el.parentElement?.clientWidth ?? 0)
    return box !== null && Math.abs(box.width - parentWidth) <= 1
  }
  await expect.poll(fillsColumn).toBe(true)
})

test('empty plan board keeps all five task columns visible', async ({ page }) => {
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [],
    taskDetails: [],
  })

  await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55')
  await page.getByRole('button', { name: 'Open task board' }).click()
  const states = ['To do', 'Doing', 'Waiting', 'Done', 'Cancelled']
  for (const state of states) {
    const region = page.getByRole('region', { name: state, exact: true })
    await expect(region).toBeVisible()
    await expect(region.getByText('0 tasks', { exact: true })).toBeVisible()
    await expect(region.getByText('No tasks', { exact: true })).toBeVisible()
  }
  await expect(page.getByText('No tasks', { exact: true })).toHaveCount(5)
  await expect(
    page.locator('[data-plan-header]').getByText('2 tasks', { exact: true }),
  ).toBeVisible()
})

test('plan board task failure is not empty and retries', async ({ page }) => {
  let attempts = 0
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [syntheticTaskSummary],
  })
  await page.route('**/api/v1/tasks**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/tasks') {
      attempts += 1
      if (attempts === 1) {
        await route.fulfill(json({ error: 'Synthetic task failure' }, 500))
        return
      }
      await route.fulfill(
        json({
          tasks: [syntheticTaskSummary],
          total: 1,
          limit: Number(url.searchParams.get('limit') ?? 100),
          offset: Number(url.searchParams.get('offset') ?? 0),
        }),
      )
      return
    }
    await route.fulfill(json(syntheticTaskDetail))
  })

  await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55')
  await page.getByRole('button', { name: 'Open task board' }).click()
  await expect(page.getByRole('alert')).toContainText('Could not load tasks')
  await expect(page.getByText('No tasks', { exact: true })).toHaveCount(0)
  const retryRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/tasks' && url.searchParams.get('plan_id') === '55'
  })
  await page.getByRole('alert').getByRole('button', { name: 'Retry' }).click()
  await retryRequestPromise
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Doing', exact: true })).toBeVisible()
  await expect(page.getByText('Synthetic task', { exact: true })).toBeVisible()
})

test('plan board handles plan and task 404 responses explicitly', async ({ page }) => {
  const requests = await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [syntheticTaskSummary],
  })
  let failPlan = true
  await page.route('**/api/v1/plans/55', async (route) => {
    if (failPlan) {
      await route.fulfill(json({ error: 'Plan not found' }, 404))
      return
    }
    await route.fallback()
  })
  await page.route('**/api/v1/tasks/99', (route) =>
    route.fulfill(json({ error: 'Task not found' }, 404)),
  )

  await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55')
  await expect(page.getByText('Plan not found', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^(Back to|Close detail)/ })).toBeVisible()
  expect(requests.some((url) => url.pathname === '/api/v1/tasks')).toBe(false)

  failPlan = false
  await page.goto('/#/graph?browser=plans')
  await page.goto('/#/graph?node=task_99&browser=plans&browserId=55')
  await expect(page.getByRole('button', { name: 'Back to plan' })).toBeVisible()
  await expect(page.locator('[data-task-detail]').getByText('Task not found')).toBeVisible()
  await expect(page.getByText('Synthetic task description.')).toHaveCount(0)
})

test('plan board ignores a late task detail response after another card opens', async ({
  page,
}) => {
  let releaseFirst: (() => void) | undefined
  let firstHandled: (() => void) | undefined
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve
  })
  const firstDone = new Promise<void>((resolve) => {
    firstHandled = resolve
  })
  const firstDetail = { ...syntheticTaskDetail, description: 'First stale task description.' }
  const secondDetail = {
    ...syntheticTaskAllDetail,
    description: 'Second current task description.',
  }
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [syntheticTaskSummary, syntheticTaskAllSummary],
  })
  await page.route('**/api/v1/tasks/66', async (route) => {
    await firstGate
    await route.fulfill(json(firstDetail)).catch(() => undefined)
    firstHandled?.()
  })
  await page.route('**/api/v1/tasks/67', (route) => route.fulfill(json(secondDetail)))

  await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55')
  await page.getByRole('button', { name: 'Open task board' }).click()
  await expect(page.getByRole('region', { name: 'Doing', exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Synthetic task/ }).click()
  await page.getByRole('button', { name: 'Back to plan' }).click()
  await page.getByRole('button', { name: /Synthetic all-met task/ }).click()
  await expect(page.locator('[data-task-detail]').getByText('2/2 met')).toBeVisible()

  releaseFirst?.()
  await firstDone
  await expect(page.locator('[data-task-detail]').getByText('2/2 met')).toBeVisible()
  await expect(page.getByText('Second current task description.')).toBeVisible()
  await expect(page.getByText('First stale task description.')).toHaveCount(0)
  await expect(page.getByText('Synthetic criterion one')).toHaveCount(0)
})

test('plan board refresh failure shows an error and retries task summaries', async ({ page }) => {
  let failTasks = false
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [syntheticTaskSummary],
  })
  await page.route('**/api/v1/tasks**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/tasks') {
      if (failTasks) {
        await route.fulfill(json({ error: 'Synthetic refresh failure' }, 500))
        return
      }
      await route.fulfill(
        json({
          tasks: [syntheticTaskSummary],
          total: 1,
          limit: Number(url.searchParams.get('limit') ?? 100),
          offset: Number(url.searchParams.get('offset') ?? 0),
        }),
      )
      return
    }
    await route.fulfill(json(syntheticTaskDetail))
  })

  await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55')
  await page.getByRole('button', { name: 'Open task board' }).click()
  await expect(page.getByRole('region', { name: 'Doing', exact: true })).toBeVisible()
  failTasks = true
  const refreshRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/tasks' && url.searchParams.get('plan_id') === '55'
  })
  await page.getByRole('button', { name: 'Refresh board' }).click()
  await refreshRequestPromise
  await expect(page.getByRole('alert')).toContainText('Could not refresh tasks')
  await expect(page.getByText(/Showing previous task summaries/)).toBeVisible()
  await expect(page.getByRole('region', { name: 'Doing', exact: true })).toBeVisible()
  await expect(page.getByText('Synthetic task', { exact: true })).toBeVisible()

  failTasks = false
  const retryRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/tasks' && url.searchParams.get('plan_id') === '55'
  })
  await page.getByRole('alert').getByRole('button', { name: 'Retry' }).click()
  await retryRequestPromise
  await expect(page.getByRole('region', { name: 'Doing', exact: true })).toBeVisible()
  await expect(page.getByText('Synthetic task', { exact: true })).toBeVisible()
})

test('plan board selected task refresh failure is explicit and retryable', async ({ page }) => {
  let failDetail = false
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [syntheticTaskSummary],
    taskDetails: [syntheticTaskDetail],
  })
  await page.route('**/api/v1/tasks/66', async (route) => {
    if (failDetail) {
      await route.fulfill(json({ error: 'Synthetic detail refresh failure' }, 500))
      return
    }
    await route.fulfill(json(syntheticTaskDetail))
  })

  await page.goto('/#/graph?node=task_66&browser=plans&browserId=55')
  await expect(page.getByText('Synthetic task description.')).toBeVisible()
  failDetail = true
  const refreshRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/tasks/66'
  })
  await page.getByRole('button', { name: 'Refresh task' }).click()
  await refreshRequestPromise
  const detailPanel = page.locator('[data-task-detail]')
  await expect(detailPanel.getByRole('alert')).toContainText('Could not load task')
  await expect(page.getByText('Synthetic task description.')).toHaveCount(0)

  failDetail = false
  const retryRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/tasks/66'
  })
  await detailPanel.getByRole('alert').getByRole('button', { name: 'Retry' }).click()
  await retryRequestPromise
  await expect(page.getByText('Synthetic task description.')).toBeVisible()
  await expect(detailPanel.getByText('1/2 met')).toBeVisible()
})

test('plan board refresh failure on plan metadata is explicit and retryable', async ({ page }) => {
  let failPlan = false
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [syntheticTaskSummary],
  })
  await page.route('**/api/v1/plans/55', async (route) => {
    if (failPlan) {
      await route.fulfill(json({ error: 'Synthetic plan refresh failure' }, 500))
      return
    }
    await route.fallback()
  })

  await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55')
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
  failPlan = true
  const refreshRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/plans/55'
  })
  await page.getByRole('button', { name: 'Refresh plan' }).click()
  await refreshRequestPromise
  await expect(page.getByRole('alert')).toContainText('Could not refresh plan')
  await expect(page.getByText(/Showing the previous plan/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()

  failPlan = false
  const retryRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/plans/55'
  })
  await page.getByRole('alert').getByRole('button', { name: 'Retry' }).click()
  await retryRequestPromise
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
})

test('plan board wraps long unbroken names and task text inside panels', async ({ page }) => {
  const longProjectName = `Project${'P'.repeat(173)}`
  const longPlanTitle = `Plan${'L'.repeat(176)}`
  const longTaskTitle = `Task${'T'.repeat(176)}`
  const longAgent = `Agent${'A'.repeat(95)}`
  const longGoal = `Goal${'G'.repeat(176)}`
  const longDescription = `Description${'D'.repeat(170)}`
  const longCriterion = `Criterion${'C'.repeat(171)}`
  const project = { ...syntheticProject, name: longProjectName }
  const plan = { ...syntheticPlan, title: longPlanTitle, goal: longGoal, project_id: 1 }
  const summary = {
    ...syntheticTaskSummary,
    title: longTaskTitle,
    state: 'todo',
    assigned_agent: longAgent,
  }
  const detail = {
    ...syntheticTaskDetail,
    title: longTaskTitle,
    description: longDescription,
    assigned_agent: longAgent,
    criteria: [{ id: 31, task_id: 66, description: longCriterion, met: true }],
  }
  await installBaseApi(page, {
    projects: [project],
    plans: [plan],
    taskSummaries: [summary],
    taskDetails: [detail],
  })

  async function expectWrappedInside(
    text: ReturnType<Page['getByText']>,
    containerSelector: string,
  ) {
    await expect(text).toBeVisible()
    const metrics = await text.evaluate((element, selector) => {
      const container = element.closest(selector)
      if (!container) throw new Error(`Missing container ${selector}`)
      const box = container.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(element)
      const rectangles = [...range.getClientRects()].filter((rect) => rect.width > 0)
      return {
        fits: rectangles.every((rect) => rect.left >= box.left - 1 && rect.right <= box.right + 1),
        lines: rectangles.length,
      }
    }, containerSelector)
    expect(metrics.fits).toBe(true)
    expect(metrics.lines).toBeGreaterThan(1)
  }

  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55&project=1&planStatus=active')
    const header = page.locator('[data-plan-header]')
    await expectWrappedInside(
      header.getByRole('heading', { name: longPlanTitle, exact: true }),
      '[data-plan-header]',
    )
    await expectWrappedInside(
      header.getByRole('link', { name: longProjectName, exact: true }),
      '[data-plan-header]',
    )
    await expectWrappedInside(header.getByText(longGoal, { exact: true }), '[data-plan-header]')
    await page.getByRole('button', { name: 'Open task board' }).click()
    const card = page.locator('[data-task-id="66"]')
    await expectWrappedInside(card.getByText(longTaskTitle, { exact: true }), '[data-task-id="66"]')
    await expectWrappedInside(
      card.getByText(`Agent ${longAgent}`, { exact: true }),
      '[data-task-id="66"]',
    )
    let overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(1)
    if (width === 390) {
      const scroll = await page.locator('[data-board-scroll]').evaluate((element) => ({
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      }))
      expect(scroll.scrollWidth).toBeGreaterThan(scroll.clientWidth)
    }

    await page.goto('/#/graph?node=task_66&browser=plans&browserId=55')
    const taskDetail = page.locator('[data-task-detail]')
    if (width >= 1280) {
      const handle = page.getByRole('separator', { name: 'Resize collections column' })
      await handle.press('Home')
      await expect
        .poll(async () => {
          const box = await taskDetail.boundingBox()
          const parentWidth = await taskDetail.evaluate((el) => el.parentElement?.clientWidth ?? 0)
          return box !== null && Math.abs(box.width - parentWidth) <= 1
        })
        .toBe(true)
    }
    await expectWrappedInside(
      taskDetail.getByRole('heading', { name: longTaskTitle, exact: true }),
      '[data-task-detail]',
    )
    await expectWrappedInside(
      taskDetail.getByText(longDescription, { exact: true }),
      '[data-task-detail]',
    )
    await expectWrappedInside(taskDetail.getByText(longCriterion), '[data-task-detail]')
    overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(1)
    if (width === 390) {
      const box = await taskDetail.boundingBox()
      if (!box) throw new Error('Missing mobile task detail')
      expect(box.width).toBeLessThanOrEqual(390)
    }
  }
})

test('documents filters and renders content as inert text', async ({ page }) => {
  const requests = await installBaseApi(page, {
    projects: [syntheticProject],
    documents: [syntheticDocument],
  })

  await page.goto('/#/graph?browser=documents')
  await expect(
    page
      .getByRole('complementary', { name: 'Collections dock' })
      .getByText('Documents', { exact: true })
      .first(),
  ).toBeVisible()
  await page.getByRole('link', { name: /Synthetic document/ }).click()

  await expect(page.getByText('Synthetic document description.')).toBeVisible()
  await expect(page.getByText(/window\.__xss = true/)).toBeVisible()
  await expect(page.locator('main script')).toHaveCount(0)

  await page.getByRole('button', { name: /^(Back to|Close detail)/ }).click()
  const documentProjectRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/documents' && url.searchParams.get('project_id') === '1'
  })
  await page.getByLabel('Project filter', { exact: true }).selectOption('1')
  const documentProjectRequest = await documentProjectRequestPromise
  await expect(page).toHaveURL(/#\/graph\?project=1&browser=documents$/)
  expect(new URL(documentProjectRequest.url()).searchParams.get('project_id')).toBe('1')

  await openFiltersIfPresent(page)
  await page.getByRole('textbox', { name: 'Document type filter' }).fill('markdown')
  const documentTypeRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return (
      url.pathname === '/api/v1/documents' && url.searchParams.get('document_type') === 'markdown'
    )
  })
  await page.getByRole('button', { name: 'Apply document type filter' }).click()
  const documentTypeRequest = await documentTypeRequestPromise
  await expect(page).toHaveURL(/#\/graph\?project=1&browser=documents&documentType=markdown$/)
  expect(new URL(documentTypeRequest.url()).searchParams.get('document_type')).toBe('markdown')
  expect(requests.every((url) => url.pathname !== '/api/v1/code-artifacts')).toBe(true)
})

test('entities paginate, filter by type, and deep-link off-page detail', async ({ page }) => {
  const relatedEntity = {
    ...syntheticEntity,
    id: 82,
    name: 'Synthetic organization',
    entity_type: 'Organization',
    notes: 'Related organization notes.',
  }
  const pageTwoEntity = {
    ...syntheticEntity,
    id: 120,
    name: 'Synthetic entity page two',
    notes: 'Off-page entity detail.',
  }
  const entities = [
    ...Array.from({ length: 20 }, (_, index) => ({
      ...syntheticEntity,
      id: index + 1,
      name: `Synthetic entity ${index + 1}`,
      created_at: `2026-03-${String(20 - index).padStart(2, '0')}T00:00:00Z`,
      updated_at: `2026-01-${String(index + 1).padStart(2, '0')}T00:00:00Z`,
    })),
    { ...relatedEntity, created_at: '2026-04-01T00:00:00Z', updated_at: '2026-01-21T00:00:00Z' },
    { ...pageTwoEntity, created_at: '2025-12-01T00:00:00Z', updated_at: '2025-12-01T00:00:00Z' },
  ]

  await installBaseApi(page, {
    projects: [syntheticProject],
    entities,
    memories: [syntheticMemory],
  })

  await page.goto('/#/graph?browser=entities')
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.getByText('22 total')).toBeVisible()
  await expect(page.getByText('Page 1 of 2')).toBeVisible()
  await page.getByRole('link', { name: 'Next page' }).click()
  await expect(page).toHaveURL(/#\/graph\?page=2&browser=entities$/)
  await page.getByRole('link', { name: /Synthetic entity page two/ }).click()
  await expect(page).toHaveURL(/#\/graph\?page=2&browser=entities&browserId=120$/)
  await expect(page.getByRole('heading', { name: 'Synthetic entity page two' })).toBeVisible()
  await expect(page.getByText('Off-page entity detail.')).toBeVisible()

  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto('/#/graph?node=entity_1&browser=entities&page=1')
  await expect(page.getByRole('heading', { name: 'Synthetic entity 1', level: 3 })).toBeVisible()
  await page.getByRole('button', { name: /^(Back to|Close detail)/ }).click()
  await expect(
    page
      .getByRole('list', { name: 'Entities' })
      .getByRole('link', { name: 'Synthetic entity 1', exact: true }),
  ).toHaveCount(0)
  await expect(page.getByText('Page 1 of 2')).toBeVisible()
  await expect(
    page
      .getByRole('list', { name: 'Entities' })
      .getByRole('link', { name: /Synthetic entity page two/ }),
  ).toHaveCount(0)

  await page.route('**/api/v1/graph/subgraph*', async (route) => {
    await route.fulfill(
      json({
        nodes: [
          { id: 'entity_20', type: 'entity', label: 'Synthetic entity 20', depth: 0, data: {} },
          {
            id: 'entity_82',
            type: 'entity',
            label: 'Synthetic organization',
            depth: 1,
            data: { entity_type: 'Organization' },
          },
        ],
        edges: [
          {
            id: 'entity_20_entity_82',
            source: 'entity_20',
            target: 'entity_82',
            type: 'entity_relationship',
            data: { relationship_type: 'works_at' },
          },
        ],
        meta: {
          center_node_id: 'entity_20',
          depth: 1,
          node_types: ['entity'],
          max_nodes: 100,
          edge_count: 1,
          truncated: false,
        },
      }),
    )
  })
  await page.goto('/#/graph?node=entity_20&browser=entities')
  await expect(page.getByRole('heading', { name: 'Synthetic entity 20', level: 3 })).toBeVisible()
  await page.route('**/api/v1/entities/20/relationships', (route) =>
    route.fulfill(
      json({
        relationships: [
          { id: 1, source_entity_id: 20, target_entity_id: 82, relationship_type: 'works_at' },
        ],
        total: 1,
      }),
    ),
  )
  await page.reload()
  await expect(
    page.getByLabel('Relationships').getByRole('link', { name: /Synthetic organization/ }),
  ).toContainText('Organization')
  await page
    .getByLabel('Relationships')
    .getByRole('link', { name: /Synthetic organization/ })
    .click()
  await expect(page).toHaveURL(/#\/graph\?node=entity_20&browser=entities&browserId=82$/)
  await expect(page.getByRole('heading', { name: 'Synthetic organization' })).toBeVisible()

  await page.getByRole('button', { name: /^(Back to|Close detail)/ }).click()
  await page.getByLabel('Entity type filter').selectOption('Organization')
  await expect(page).toHaveURL(/#\/graph\?node=entity_20&browser=entities&entityType=Organization$/)
})

test('code artifacts show readable inert source with project/language filters', async ({
  page,
}) => {
  await installBaseApi(page, {
    projects: [syntheticProject],
    codeArtifacts: [syntheticCode],
  })

  await page.goto('/#/graph?browser=code')
  await expect(
    page
      .getByRole('complementary', { name: 'Collections dock' })
      .getByText('Code', { exact: true })
      .first(),
  ).toBeVisible()
  await page.getByRole('link', { name: /Synthetic code artifact/ }).click()
  await expect(page.getByText('Synthetic code description.')).toBeVisible()
  await expect(page.getByText('const synthetic = true').first()).toBeVisible()
  await expect(page.locator('main script')).toHaveCount(0)

  await page.getByRole('button', { name: /^(Back to|Close detail)/ }).click()
  const codeProjectRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/code-artifacts' && url.searchParams.get('project_id') === '1'
  })
  await page.getByLabel('Project filter', { exact: true }).selectOption('1')
  await codeProjectRequestPromise
  await expect(page).toHaveURL(/#\/graph\?project=1&browser=code$/)

  await openFiltersIfPresent(page)
  await page.getByRole('textbox', { name: 'Language filter' }).fill('typescript')
  const codeLanguageRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return (
      url.pathname === '/api/v1/code-artifacts' && url.searchParams.get('language') === 'typescript'
    )
  })
  await page.getByRole('button', { name: 'Apply language filter' }).click()
  const codeLanguageRequest = await codeLanguageRequestPromise
  await expect(page).toHaveURL(/#\/graph\?project=1&browser=code&language=typescript$/)
  const codeLanguageUrl = new URL(codeLanguageRequest.url())
  expect(codeLanguageUrl.searchParams.get('project_id')).toBe('1')
  expect(codeLanguageUrl.searchParams.get('language')).toBe('typescript')
})

test('files shows metadata without binary data when enabled', async ({ page }) => {
  await installBaseApi(page, {
    capabilities: {
      schema_version: 1,
      capabilities: { planning: true, skills: false, files: true, activity_stream: false },
    },
    projects: [syntheticProject],
    files: [syntheticFile],
  })

  await page.goto('/#/graph?node=file_75&browser=files')
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.getByText('Synthetic file description.')).toBeVisible()
  await expect(page.getByText('image/png').last()).toBeVisible()
  await expect(page.getByText('c2VjcmV0LWJpbmFyeS1kYXRh')).toHaveCount(0)
  await expect(page.getByText('Binary content is not displayed.')).toBeVisible()

  await page.getByRole('button', { name: /^(Back to|Close detail)/ }).click()
  const fileProjectRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/files' && url.searchParams.get('project_id') === '1'
  })
  await page.getByLabel('Project filter', { exact: true }).selectOption('1')
  await fileProjectRequestPromise
  await expect(page).toHaveURL(/#\/graph\?node=file_75&project=1&browser=files$/)

  await openFiltersIfPresent(page)
  await page.getByRole('textbox', { name: 'MIME type filter' }).fill('image/png')
  const fileMimeRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/files' && url.searchParams.get('mime_type') === 'image/png'
  })
  await page.getByRole('button', { name: 'Apply MIME filter' }).click()
  const fileMimeRequest = await fileMimeRequestPromise
  await expect(page).toHaveURL(/#\/graph\?node=file_75&project=1&browser=files&mime=image%2Fpng$/)
  expect(new URL(fileMimeRequest.url()).searchParams.get('mime_type')).toBe('image/png')
})

test('files disabled blocks data and filter requests', async ({ page }) => {
  const requests = await installBaseApi(page, {
    capabilities: {
      schema_version: 1,
      capabilities: { planning: true, skills: false, files: false, activity_stream: false },
    },
    projects: [syntheticProject],
    files: [syntheticFile],
  })

  await page.goto('/#/graph?browser=files')
  await expect(page.getByText('Files are unavailable')).toBeVisible()
  await expect(page.getByText('not requested')).toBeVisible()
  expect(requests.some((url) => url.pathname === '/api/v1/files')).toBe(false)
  expect(requests.some((url) => url.pathname === '/api/v1/projects')).toBe(false)
})

test('skills shows content, associations and importance_threshold filter', async ({ page }) => {
  await installBaseApi(page, {
    capabilities: {
      schema_version: 1,
      capabilities: { planning: true, skills: true, files: false, activity_stream: false },
    },
    projects: [syntheticProject],
    skills: [syntheticSkill],
  })

  await page.goto('/#/graph?node=skill_76&browser=skills')
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.getByText('Synthetic skill description.')).toBeVisible()
  await expect(page.getByText(/Do the synthetic steps/)).toBeVisible()
  // The license value rides the write editor, which this stub does not
  // advertise; the read-only detail is covered by the asserts above.
  await page.getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByLabel('Node budget')).toBeVisible()
  await expect(page.getByLabel('Node budget')).toHaveAttribute('placeholder', 'Unlimited')
  await expect(page.getByRole('button', { name: 'Unlimited' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Apply' })).toHaveCount(0)
  await page.getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByText('Linked memories')).toBeVisible()
  await expect(page.getByText('901')).toBeVisible()

  await page.getByRole('button', { name: /^(Back to|Close detail)/ }).click()
  const skillProjectRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/skills' && url.searchParams.get('project_id') === '1'
  })
  await page.getByLabel('Project filter', { exact: true }).selectOption('1')
  await skillProjectRequestPromise

  const skillImportanceRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/skills' && url.searchParams.get('importance_threshold') === '8'
  })
  await openFiltersIfPresent(page)
  await page.getByLabel('Minimum importance').selectOption('8')
  const skillImportanceRequest = await skillImportanceRequestPromise
  await expect(page).toHaveURL(/#\/graph\?node=skill_76&project=1&importance=8&browser=skills$/)
  const skillImportanceUrl = new URL(skillImportanceRequest.url())
  expect(skillImportanceUrl.searchParams.get('project_id')).toBe('1')
  expect(skillImportanceUrl.searchParams.get('importance_threshold')).toBe('8')
  expect(skillImportanceUrl.searchParams.has('importance_min')).toBe(false)
})

test('skills disabled blocks data requests', async ({ page }) => {
  const requests = await installBaseApi(page, {
    capabilities: {
      schema_version: 1,
      capabilities: { planning: true, skills: false, files: false, activity_stream: false },
    },
    projects: [syntheticProject],
    skills: [syntheticSkill],
  })

  await page.goto('/#/graph?browser=skills')
  await expect(page.getByText('Skills are unavailable')).toBeVisible()
  expect(requests.some((url) => url.pathname === '/api/v1/skills')).toBe(false)
  expect(requests.some((url) => url.pathname === '/api/v1/projects')).toBe(false)
})

test('timeline paginates activity and labels historical snapshots', async ({ page }) => {
  const requests = await installBaseApi(page, {
    activity: [syntheticEvent],
  })
  // Give the activity endpoint a real total so page controls are exercised.
  await page.unroute('**/api/v1/**')
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/activity') {
      await route.fulfill(
        json({
          events: [syntheticEvent],
          total: 45,
          limit: Number(url.searchParams.get('limit') ?? 50),
          offset: Number(url.searchParams.get('offset') ?? 0),
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'Unexpected test request' }, 500))
  })

  await page.goto('/#/graph?stream=1')
  await expect(page.getByRole('heading', { name: 'Activity Stream' })).toBeVisible()
  await expect(page.getByText('updated memory #901')).toBeVisible()
  await page.locator('summary').first().click()
  await expect(page.getByText(/Historical snapshot/)).toBeVisible()
  await expect(page.locator('pre').filter({ hasText: 'Historical title' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open memory #901' })).toHaveAttribute(
    'href',
    /node=memory_901/,
  )

  const firstList = requests.filter((url) => url.pathname === '/api/v1/activity').at(-1)
  // The activity region is half-height beside In this view, so the
  // fitted page size replaces the fixed 20: rows never scroll.
  const fittedLimit = firstList?.searchParams.get('limit') ?? ''
  expect(Number(fittedLimit)).toBeGreaterThanOrEqual(1)
  expect(Number(fittedLimit)).toBeLessThanOrEqual(20)
  expect(firstList?.searchParams.get('offset')).toBe('0')

  const timelinePageRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/activity' && url.searchParams.get('offset') !== '0'
  })
  await page.getByRole('link', { name: 'Page 2' }).click()
  const timelinePageRequest = await timelinePageRequestPromise
  await expect(page).toHaveURL(/#\/graph\?stream=1&streamPage=2$/)
  expect(new URL(timelinePageRequest.url()).searchParams.get('offset')).toBe(
    new URL(timelinePageRequest.url()).searchParams.get('limit'),
  )

  const timelineEntityRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/activity' && url.searchParams.get('entity_type') === 'memory'
  })
  await page.getByLabel('Entity type filter').selectOption('memory')
  const timelineEntityRequest = await timelineEntityRequestPromise
  await expect(page).toHaveURL(/#\/graph\?stream=1&streamEntity=memory$/)
  expect(new URL(timelineEntityRequest.url()).searchParams.get('entity_type')).toBe('memory')

  const timelineActionRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/activity' && url.searchParams.get('action') === 'updated'
  })
  await page.getByLabel('Action filter').selectOption('updated')
  const timelineActionRequest = await timelineActionRequestPromise
  await expect(page).toHaveURL(/#\/graph\?stream=1&streamEntity=memory&streamAction=updated$/)
  const timelineActionUrl = new URL(timelineActionRequest.url())
  expect(timelineActionUrl.searchParams.get('entity_type')).toBe('memory')
  expect(timelineActionUrl.searchParams.get('action')).toBe('updated')
})

test('planning disabled does not request plans, tasks or project options', async ({ page }) => {
  const requests = await installBaseApi(page, {
    capabilities: {
      schema_version: 1,
      capabilities: { planning: false, skills: false, files: false, activity_stream: false },
    },
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [syntheticTaskSummary, syntheticTaskAllSummary],
    taskDetails: [syntheticTaskDetail, syntheticTaskAllDetail, syntheticWrongPlanTask],
  })

  await page.goto('/#/graph?browser=plans')
  await expect(page.getByText('Planning is unavailable')).toBeVisible()
  expect(requests.some((url) => url.pathname === '/api/v1/plans')).toBe(false)
  expect(requests.some((url) => url.pathname === '/api/v1/tasks')).toBe(false)
  expect(requests.some((url) => url.pathname === '/api/v1/projects')).toBe(false)

  await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55')
  await expect(
    page
      .getByRole('complementary', { name: 'Collections dock' })
      .getByText('Planning is unavailable'),
  ).toBeVisible()
  expect(requests.some((url) => url.pathname === '/api/v1/plans')).toBe(false)
  expect(requests.some((url) => url.pathname === '/api/v1/tasks')).toBe(false)
  expect(requests.some((url) => /^\/api\/v1\/plans\/\d+$/.test(url.pathname))).toBe(false)
  expect(requests.some((url) => url.pathname === '/api/v1/projects')).toBe(false)
})

test('unknown capability discovery allows a careful files read', async ({ page }) => {
  const requests = await installBaseApi(page, {
    capabilitiesStatus: 500,
    projects: [syntheticProject],
    files: [syntheticFile],
  })

  await page.goto('/#/graph?browser=files')
  await expect(page.getByText(/File availability is unknown/)).toBeVisible()
  await expect(page.getByRole('link', { name: /synthetic\.png/ })).toBeVisible()
  expect(requests.some((url) => url.pathname === '/api/v1/files')).toBe(true)
  expect(requests.some((url) => url.pathname === '/api/v1/projects')).toBe(true)
})

test('remaining pages remain usable across 390, 1024 and 1440 widths', async ({ page }) => {
  await installBaseApi(page, {
    capabilities: {
      schema_version: 1,
      capabilities: { planning: true, skills: true, files: true, activity_stream: false },
    },
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [syntheticTaskSummary, syntheticTaskAllSummary],
    taskDetails: [syntheticTaskDetail, syntheticTaskAllDetail, syntheticWrongPlanTask],
    documents: [syntheticDocument],
    codeArtifacts: [syntheticCode],
    files: [syntheticFile],
    skills: [syntheticSkill],
    activity: [syntheticEvent],
  })

  const pages: { hash: string; heading: string; listTitle: string }[] = [
    { hash: '#/dashboard', heading: 'Graph', listTitle: '' },
    { hash: '#/projects', heading: 'Projects', listTitle: 'Projects' },
    { hash: '#/plans', heading: 'Plans', listTitle: 'Plans' },
    { hash: '#/documents', heading: 'Documents', listTitle: 'Documents' },
    { hash: '#/code', heading: 'Code', listTitle: 'Code artifacts' },
    { hash: '#/files', heading: 'Files', listTitle: 'Files' },
    { hash: '#/skills', heading: 'Skills', listTitle: 'Skills' },
    { hash: '#/entities', heading: 'Entities', listTitle: 'Entities' },
    { hash: '#/timeline', heading: 'Timeline', listTitle: 'Activity Stream' },
  ]

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1024, height: 900 },
    { width: 1440, height: 1000 },
  ]) {
    await page.setViewportSize(viewport)
    for (const item of pages) {
      await page.goto(item.hash)
      if (item.hash === '#/plans') {
        await expect(
          page
            .getByRole('complementary', { name: 'Collections dock' })
            .getByText('Plans', { exact: true })
            .first(),
        ).toBeVisible()
      } else if (item.hash === '#/timeline') {
        await expect(page.getByRole('heading', { name: 'Activity Stream' })).toBeVisible()
      } else {
        await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
      }
      if (item.listTitle && item.hash !== '#/timeline') {
        await expect(
          page
            .getByRole('complementary', { name: 'Collections dock' })
            .getByText(item.listTitle === 'Code artifacts' ? 'Code' : item.listTitle, {
              exact: true,
            })
            .first(),
        ).toBeVisible()
      }
      if (item.hash === '#/dashboard') {
        if (viewport.width === 390) {
          await page.getByRole('button', { name: 'Toggle in this view panel' }).click()
        }
        // At sheet widths an open left surface takes precedence over
        // In this view; close it so the status region shows.
        const dock = page.getByRole('complementary', { name: 'Collections dock' })
        if ((await dock.count()) > 0) {
          await dock
            .getByRole('button', { name: /Close .* panel/ })
            .first()
            .click()
        }
        await expect(page.getByText(/No connections between the visible nodes/)).toBeVisible()
      } else if (item.hash === '#/projects') {
        await expect(
          page
            .getByRole('list', { name: 'Projects' })
            .or(page.getByText('No projects found', { exact: true })),
        ).toBeVisible()
      } else if (item.hash === '#/plans') {
        await expect(
          page
            .getByRole('list', { name: 'Plans' })
            .or(page.getByText('No plans found', { exact: true })),
        ).toBeVisible()
      } else if (item.hash === '#/documents') {
        await expect(
          page
            .getByRole('list', { name: 'Documents' })
            .or(page.getByText('No documents found', { exact: true })),
        ).toBeVisible()
      } else if (item.hash === '#/code') {
        await expect(
          page
            .getByRole('list', { name: 'Code artifacts' })
            .or(page.getByText('No code artifacts found', { exact: true })),
        ).toBeVisible()
      } else if (item.hash === '#/files') {
        await expect(
          page
            .getByRole('list', { name: 'Files' })
            .or(page.getByText('No files found', { exact: true })),
        ).toBeVisible()
      } else if (item.hash === '#/skills') {
        await expect(
          page
            .getByRole('list', { name: 'Skills' })
            .or(page.getByText('No skills found', { exact: true })),
        ).toBeVisible()
      } else if (item.hash === '#/entities') {
        await expect(
          page
            .getByRole('list', { name: 'Entities' })
            .or(page.getByText('No entities found', { exact: true })),
        ).toBeVisible()
      } else if (item.hash === '#/timeline') {
        await expect(
          page
            .getByRole('list', { name: 'Activity events' })
            .or(page.getByText('No activity events', { exact: true })),
        ).toBeVisible()
      }
      await expect(
        page.getByRole('region', { name: 'Browse collections' }).getByRole('alert'),
      ).toHaveCount(0)
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow).toBeLessThanOrEqual(1)
    }
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/graph?browser=projects')
  await expect
    .poll(
      async () => {
        await page
          .getByRole('link', { name: /Synthetic project/ })
          .evaluate((element) => element.scrollIntoView({ block: 'center' }))
        const box = await page.getByRole('link', { name: /Synthetic project/ }).boundingBox()
        return box !== null && box.y > 120 && box.y + box.height < 844
      },
      { timeout: 10_000 },
    )
    .toBe(true)
  await page.getByRole('link', { name: /Synthetic project/ }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Synthetic project description.').first()).toBeVisible()
  const detailOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(detailOverflow).toBeLessThanOrEqual(1)

  await page.goto('/#/graph?browser=projects')
  await expect(page.getByRole('link', { name: /Synthetic project/ })).toBeVisible()

  await page.goto('/#/graph?browser=plans')
  // The inspector overlay from the projects segment covers most of
  // the phone-width board list; dismiss it as a user would.
  // Dismiss any covering sheet (detail surface, then activity) so
  // the plans browser row is reachable at phone width.
  const closeDetail = page.getByRole('button', { name: /^(Back to|Close detail)/ })
  if ((await closeDetail.count()) > 0) await closeDetail.click()
  const closeActivity = page.getByRole('button', { name: 'Close Activity Stream panel' })
  if ((await closeActivity.count()) > 0) await closeActivity.click()
  await page.getByRole('link', { name: /Synthetic plan/ }).click()
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
  await page.getByRole('button', { name: 'Open task board' }).click()
  await page.getByRole('button', { name: 'Back to plans browser' }).click()
  await page.getByRole('button', { name: 'Toggle Plans panel' }).click()
  await page.getByRole('button', { name: 'Close In this view panel' }).click()
  await page.getByRole('button', { name: /Synthetic task/ }).click()
  await expect(page.locator('[data-task-detail]')).toBeFocused()
  await expect(page.getByText('Synthetic task description.')).toBeVisible()
  await page.getByRole('button', { name: 'Back to plan' }).click()
  await expect(page.locator('[data-plan-board]')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
})

test('new page routes survive reload and browser back/forward', async ({ page }) => {
  await installBaseApi(page, { projects: [syntheticProject] })
  await page.goto('/#/graph?browser=projects')
  await page.goto('/#/graph?node=project_1&browser=projects')
  await expect(page.getByText('Synthetic project description.').first()).toBeVisible()
  await page.reload()
  await expect(page.getByText('Synthetic project description.').first()).toBeVisible()
  await page.goBack()
  await expect(
    page
      .getByRole('complementary', { name: 'Collections dock' })
      .getByText('Projects', { exact: true })
      .first(),
  ).toBeVisible()
  await page.goForward()
  await expect(page.getByText('Synthetic project description.').first()).toBeVisible()
})

test('new page list errors retry and detail 404 are explicit', async ({ page }) => {
  // Fail until Retry is clicked: StrictMode double-invokes the mount
  // fetch in dev, so fail-first-then-succeed races the alert assert.
  let retryClicked = false
  await page.route('**/health', (route) => route.fulfill(json({ status: 'healthy' })))
  await page.route('**/api/v1/auth/info', (route) =>
    route.fulfill(json({ authEnabled: false, authMode: 'disabled' })),
  )
  await page.route('**/api/v1/projects?**', (route) => {
    const url = new URL(route.request().url())
    route.fulfill(
      json({
        projects: [syntheticProject],
        total: 1,
        limit: Number(url.searchParams.get('limit') ?? 100),
        offset: Number(url.searchParams.get('offset') ?? 0),
      }),
    )
  })
  await page.route('**/api/v1/documents?**', async (route) => {
    const url = new URL(route.request().url())
    if (!retryClicked) {
      await route.fulfill(json({ error: 'Synthetic list failure' }, 500))
      return
    }
    await route.fulfill(
      json({
        documents: [syntheticDocument],
        total: 1,
        limit: Number(url.searchParams.get('limit') ?? 20),
        offset: Number(url.searchParams.get('offset') ?? 0),
      }),
    )
  })
  await page.route('**/api/v1/documents/73', (route) =>
    route.fulfill(json({ error: 'Document not found' }, 404)),
  )

  await page.goto('/#/graph?browser=documents')
  const documentsRegion = page.getByRole('region', { name: 'Browse collections' })
  await expect(documentsRegion.getByRole('alert')).toContainText('Could not load documents')
  retryClicked = true
  await documentsRegion.getByRole('button', { name: 'Retry' }).click()
  await page.getByRole('link', { name: /Synthetic document/ }).click()
  await expect(page.getByText(/No document with id \d+ exists/)).toBeVisible()
})

test('per-type entries open the graph with hosted panels', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    documents: [syntheticDocument],
  })

  await page.goto('/#/dashboard')
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await page.goto('/#/graph?browser=projects')
  await expect(
    page
      .getByRole('complementary', { name: 'Collections dock' })
      .getByText('Projects', { exact: true })
      .first(),
  ).toBeVisible()
  await page.goto('/#/graph?browser=documents')
  await expect(
    page
      .getByRole('complementary', { name: 'Collections dock' })
      .getByText('Documents', { exact: true })
      .first(),
  ).toBeVisible()

  expect(requests.some((url) => url.includes('/api/v1/graph'))).toBe(true)
})

test('new page detail ignores a late response for a previous selection', async ({ page }) => {
  const projectA = {
    ...syntheticProject,
    id: 1,
    name: 'Synthetic project A',
    description: 'Project A description.',
  }
  const projectB = {
    ...syntheticProject,
    id: 2,
    name: 'Synthetic project B',
    description: 'Project B description.',
  }
  let releaseA: (() => void) | undefined
  const gate = new Promise<void>((resolve) => {
    releaseA = resolve
  })

  await installBaseApi(page, { projects: [projectA, projectB] })
  await page.route('**/api/v1/projects/1', async (route) => {
    await gate
    await route.fulfill(json(projectA)).catch(() => undefined)
  })

  await page.goto('/#/graph?browser=projects')
  await page.getByRole('link', { name: /Synthetic project A/ }).click()
  await page.getByRole('button', { name: /^(Back to|Close detail)/ }).click()
  await page.getByRole('link', { name: /Synthetic project B/ }).click()
  await expect(page.getByText('Project B description.')).toBeVisible()

  releaseA?.()
  await page.waitForTimeout(300)
  await expect(page.getByText('Project B description.')).toBeVisible()
  await expect(page.getByText('Project A description.')).toHaveCount(0)
})

test('task detail from another plan is not shown as a child of the selected plan', async ({
  page,
}) => {
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [syntheticTaskSummary],
    taskDetails: [syntheticTaskDetail, syntheticWrongPlanTask],
  })

  await page.goto('/#/graph?node=task_77&browser=plans&browserId=55')
  await expect(page.getByText(/belongs to another plan/)).toBeVisible()
  await page.getByRole('button', { name: 'Open this task in its plan' }).click()
  await expect(page.getByText('Synthetic task description.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Back to plan' })).toBeVisible()
  await expect(page.getByText('Synthetic criterion one')).toBeVisible()
})

test('timeline out-of-range page offers first/last recovery and preserves filters', async ({
  page,
}) => {
  const requests: URL[] = []
  await page.route('**/health', (route) => route.fulfill(json({ status: 'healthy' })))
  await page.route('**/.well-known', (route) =>
    route.fulfill(
      json({
        schema_version: 1,
        capabilities: { planning: true, skills: false, files: false, activity_stream: false },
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
    if (url.pathname === '/api/v1/activity') {
      const offset = Number(url.searchParams.get('offset') ?? 0)
      await route.fulfill(
        json({
          events: offset === 0 ? [syntheticEvent] : [],
          total: 2,
          limit: 20,
          offset,
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'Unexpected test request' }, 500))
  })

  await page.goto('/#/graph?stream=1&streamPage=999&streamEntity=memory&streamAction=updated')
  await expect(page.getByText('No activity events on this page')).toBeVisible()
  await expect(page.getByText(/Page 999 is outside the available range/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'First page' })).toHaveAttribute(
    'href',
    '#/graph?stream=1&streamEntity=memory&streamAction=updated',
  )
  await expect(page.getByRole('link', { name: 'Last page (1)' })).toHaveAttribute(
    'href',
    '#/graph?stream=1&streamEntity=memory&streamAction=updated',
  )
  const recoveryRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/activity' && url.searchParams.get('offset') === '0'
  })
  await page.getByRole('link', { name: 'Last page (1)' }).click()
  const recoveryRequest = await recoveryRequestPromise
  await expect(page).toHaveURL(/#\/graph\?stream=1&streamEntity=memory&streamAction=updated$/)
  const recoveryUrl = new URL(recoveryRequest.url())
  expect(recoveryUrl.searchParams.get('offset')).toBe('0')
  expect(recoveryUrl.searchParams.get('entity_type')).toBe('memory')
  expect(recoveryUrl.searchParams.get('action')).toBe('updated')
})

test('dashboard address contains long titles at all widths on the graph', async ({ page }) => {
  const longTitle = 'Synthetic dashboard title '.repeat(8)
  await installBaseApi(page, {
    memories: [{ ...syntheticMemory, title: longTitle }],
  })

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1024, height: 900 },
    { width: 1440, height: 1000 },
  ]) {
    await page.setViewportSize(viewport)
    await page.goto('/#/dashboard')
    await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
    const memoriesToggle = page.getByRole('button', { name: 'Toggle Memories panel' })
    if ((await memoriesToggle.getAttribute('aria-pressed')) !== 'true') {
      await memoriesToggle.click()
    }
    await expect(page.getByRole('link', { name: longTitle })).toBeVisible()
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(1)
  }
})

test('document type filter supports arbitrary current and custom values', async ({ page }) => {
  const architecture = { ...syntheticDocument, id: 88, document_type: 'architecture' }
  await installBaseApi(page, {
    projects: [syntheticProject],
    documents: [architecture],
  })

  const architectureRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return (
      url.pathname === '/api/v1/documents' &&
      url.searchParams.get('document_type') === 'architecture'
    )
  })
  await page.goto('/#/graph?browser=documents&documentType=architecture')
  const architectureRequest = await architectureRequestPromise
  await expect(page.getByRole('list', { name: 'Documents' })).toBeVisible()
  const typeFilter = page.getByRole('textbox', { name: 'Document type filter' })
  await openFiltersIfPresent(page)
  await expect(typeFilter).toHaveValue('architecture')
  expect(new URL(architectureRequest.url()).searchParams.get('document_type')).toBe('architecture')

  await typeFilter.fill('whitepaper')
  const customTypeRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return (
      url.pathname === '/api/v1/documents' && url.searchParams.get('document_type') === 'whitepaper'
    )
  })
  await page.getByRole('button', { name: 'Apply document type filter' }).click()
  const customTypeRequest = await customTypeRequestPromise
  await expect(page).toHaveURL(/#\/graph\?browser=documents&documentType=whitepaper$/)
  expect(new URL(customTypeRequest.url()).searchParams.get('document_type')).toBe('whitepaper')
  await expect(page.getByText('No documents found', { exact: true })).toBeVisible()
})

test('access denied stops later capability discovery on optional pages', async ({ page }) => {
  const requests: URL[] = []
  let wellKnownRequests = 0
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/.well-known') wellKnownRequests += 1
  })
  await page.route('**/health', (route) => route.fulfill(json({ status: 'healthy' })))
  await page.route('**/.well-known', (route) =>
    route.fulfill(
      json({
        schema_version: 1,
        capabilities: { planning: true, skills: false, files: false, activity_stream: false },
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
    if (url.pathname === '/api/v1/documents') {
      await route.fulfill(json({ error: 'Denied' }, 403))
      return
    }
    await route.fulfill(json({ error: 'Unexpected test request' }, 500))
  })

  await page.goto('/#/graph?browser=documents')
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible()
  const wellKnownAtBlock = wellKnownRequests
  await page.goto('/#/graph?browser=files')
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible()
  await page.waitForTimeout(300)
  expect(wellKnownRequests).toBe(wellKnownAtBlock)
  expect(requests.some((url) => url.pathname === '/api/v1/files')).toBe(false)
})

test('health 503 still allows capability discovery and optional pages', async ({ page }) => {
  await page.route('**/health', (route) => route.fulfill(json({ error: 'initialising' }, 503)))
  await page.route('**/.well-known', (route) =>
    route.fulfill(
      json({
        schema_version: 1,
        capabilities: { planning: true, skills: false, files: true, activity_stream: false },
      }),
    ),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/projects') {
      await route.fulfill(
        json({
          projects: [syntheticProject],
          total: 1,
          limit: Number(url.searchParams.get('limit') ?? 20),
          offset: Number(url.searchParams.get('offset') ?? 0),
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/plans') {
      await route.fulfill(
        json({
          plans: [syntheticPlan],
          total: 1,
          limit: Number(url.searchParams.get('limit') ?? 20),
          offset: Number(url.searchParams.get('offset') ?? 0),
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/plans/55') {
      await route.fulfill(json(syntheticPlan))
      return
    }
    if (url.pathname === '/api/v1/tasks') {
      await route.fulfill(
        json({
          tasks: [],
          total: 0,
          limit: Number(url.searchParams.get('limit') ?? 100),
          offset: Number(url.searchParams.get('offset') ?? 0),
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/files') {
      await route.fulfill(
        json({
          files: [syntheticFile],
          total: 1,
          limit: Number(url.searchParams.get('limit') ?? 20),
          offset: Number(url.searchParams.get('offset') ?? 0),
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/memories') {
      await route.fulfill(json({ memories: [syntheticMemory], total: 1, limit: 5, offset: 0 }))
      return
    }
    if (url.pathname === '/api/v1/activity') {
      await route.fulfill(json({ events: [syntheticEvent], total: 1, limit: 5, offset: 0 }))
      return
    }
    await route.fulfill(json({ error: 'Unexpected test request' }, 500))
  })

  await page.goto('/#/dashboard')
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.getByText('Unavailable here: Skills, Activity stream')).toBeVisible()

  await page.goto('/#/graph?browser=plans')
  await expect(page.getByRole('link', { name: /Synthetic plan/ })).toBeVisible({
    timeout: 10_000,
  })
  await expect(page.getByText('Checking planning availability…')).toHaveCount(0)

  await page.goto('/#/graph?browser=files')
  await expect(page.getByRole('link', { name: /synthetic\.png/ })).toBeVisible({
    timeout: 10_000,
  })
  await expect(page.getByText('Checking file availability…')).toHaveCount(0)

  await page.goto('/#/graph?browser=skills')
  await expect(page.getByText('Skills are unavailable')).toBeVisible()
})

test('network failure reaches unknown capability and retryable resource errors', async ({
  page,
}) => {
  let online = false
  await page.route('**/health', (route) =>
    online
      ? route.fulfill(json({ status: 'healthy' }))
      : route.fulfill(json({ error: 'down' }, 503)),
  )
  await page.route('**/.well-known', (route) =>
    online
      ? route.fulfill(
          json({
            schema_version: 1,
            capabilities: { planning: true, skills: false, files: false, activity_stream: false },
          }),
        )
      : route.fulfill(json({ error: 'down' }, 503)),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (!online) {
      await route.fulfill(json({ error: 'Network unavailable' }, 503))
      return
    }
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/projects') {
      await route.fulfill(
        json({
          projects: [syntheticProject],
          total: 1,
          limit: Number(url.searchParams.get('limit') ?? 20),
          offset: Number(url.searchParams.get('offset') ?? 0),
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/plans') {
      await route.fulfill(
        json({
          plans: [syntheticPlan],
          total: 1,
          limit: Number(url.searchParams.get('limit') ?? 20),
          offset: Number(url.searchParams.get('offset') ?? 0),
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/plans/55') {
      await route.fulfill(json(syntheticPlan))
      return
    }
    if (url.pathname === '/api/v1/tasks') {
      await route.fulfill(
        json({
          tasks: [],
          total: 0,
          limit: Number(url.searchParams.get('limit') ?? 100),
          offset: Number(url.searchParams.get('offset') ?? 0),
        }),
      )
      return
    }
    if (url.pathname === '/api/v1/memories') {
      await route.fulfill(json({ memories: [syntheticMemory], total: 1, limit: 5, offset: 0 }))
      return
    }
    if (url.pathname === '/api/v1/activity') {
      await route.fulfill(json({ events: [syntheticEvent], total: 1, limit: 5, offset: 0 }))
      return
    }
    await route.fulfill(json({ error: 'Unexpected test request' }, 500))
  })

  await page.goto('/#/dashboard')
  await expect(page.getByText(/Discovery status unknown/).first()).toBeVisible({
    timeout: 10_000,
  })
  await expect(page.getByRole('button', { name: 'Retry discovery' })).toBeVisible()
  await expect(page.getByText('Checking', { exact: true })).toBeHidden()

  await page.goto('/#/graph?browser=plans')
  await expect(
    page
      .getByRole('region', { name: 'Browse collections' })
      .getByText(/Planning availability is unknown/),
  ).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Browse collections' }).getByRole('alert'),
  ).toContainText('Could not load plans')
  await expect(page.getByText('Checking planning availability…')).toHaveCount(0)

  online = true
  await page
    .getByRole('region', { name: 'Browse collections' })
    .getByRole('alert')
    .getByRole('button', { name: 'Retry' })
    .click()
  await expect(page.getByRole('link', { name: /Synthetic plan/ })).toBeVisible({
    timeout: 10_000,
  })

  await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55')
  await expect(
    page
      .getByRole('region', { name: 'Browse collections' })
      .getByText(/Planning availability is unknown/),
  ).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
  await page.getByRole('button', { name: 'Open task board' }).click()
  await expect(page.getByRole('region', { name: 'To do', exact: true })).toBeVisible()
  await expect(page.getByText('No tasks', { exact: true })).toHaveCount(5)
})

test('plan board shows project names from a deep link without loading all plans', async ({
  page,
}) => {
  const requests = await installBaseApi(page, {
    capabilities: {
      schema_version: 1,
      capabilities: { planning: true, skills: false, files: false, activity_stream: false },
    },
    projects: [syntheticProject],
    plans: [syntheticPlan, { ...syntheticPlan, id: 56, title: 'Second synthetic plan' }],
    taskSummaries: [],
    taskDetails: [],
  })

  await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55')
  const header = page.locator('[data-plan-header]')
  await expect(header.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
  await expect(header.getByRole('link', { name: 'Synthetic project', exact: true })).toBeVisible()
  // The plans list surface stays unmounted behind the detail, so
  // neither list endpoint is requested at all.
  expect(requests.filter((url) => url.pathname === '/api/v1/plans')).toHaveLength(0)
  expect(requests.filter((url) => url.pathname === '/api/v1/projects')).toHaveLength(0)
  expect(requests.filter((url) => url.pathname === '/api/v1/projects/1')).toHaveLength(1)

  await page.goto('/#/graph?node=plan_56&browser=plans&browserId=56')
  await expect(header.getByRole('heading', { name: 'Second synthetic plan' })).toBeVisible()
  await expect(header.getByRole('link', { name: 'Synthetic project', exact: true })).toBeVisible()
  expect(requests.filter((url) => url.pathname === '/api/v1/projects')).toHaveLength(0)
  expect(requests.filter((url) => url.pathname === '/api/v1/projects/1')).toHaveLength(2)
  expect(requests.filter((url) => url.pathname === '/api/v1/plans')).toHaveLength(0)
})

test('all resource pages resize, fit and expand/restore their detail pane', async ({ page }) => {
  const longProjectName =
    'Synthetic project with a deliberately long descriptive name for narrow screens'
  await installBaseApi(page, {
    capabilities: {
      schema_version: 1,
      capabilities: { planning: true, skills: true, files: true, activity_stream: false },
    },
    projects: [{ ...syntheticProject, name: longProjectName }],
    plans: [syntheticPlan],
    taskSummaries: [syntheticTaskSummary],
    taskDetails: [syntheticTaskDetail],
    documents: [syntheticDocument],
    codeArtifacts: [syntheticCode],
    files: [syntheticFile],
    skills: [syntheticSkill],
    entities: [syntheticEntity],
  })

  const pages = [
    {
      hash: '#/graph?node=project_1&browser=projects',
      list: 'Projects',
      detail: 'Synthetic project',
    },
    {
      hash: '#/graph?node=document_73&browser=documents',
      list: 'Documents',
      detail: 'Synthetic document',
    },
    {
      hash: '#/graph?node=code_artifact_74&browser=code',
      list: 'Code artifacts',
      detail: 'Synthetic code artifact',
    },
    {
      hash: '#/graph?node=file_75&browser=files',
      list: 'Files',
      detail: 'synthetic.png',
    },
    {
      hash: '#/graph?node=skill_76&browser=skills',
      list: 'Skills',
      detail: 'synthetic-skill',
    },
    {
      hash: '#/graph?node=entity_81&browser=entities',
      list: 'Entities',
      detail: 'Synthetic entity',
    },
  ]

  // The detail surface is the one left column: deep links land in
  // it directly (no stacked list+detail panes, no hosted resize
  // handle), bounded by the column width, without page overflow.
  await page.setViewportSize({ width: 1440, height: 1000 })
  for (const item of pages) {
    await page.goto(item.hash)
    await expect(page.getByRole('heading', { name: item.detail })).toBeVisible()
    await expect(page.locator('[data-resize-handle]')).toHaveCount(0)
    await expect(page.locator('[data-resource-detail]')).toHaveCount(0)
    const columnBox = await page.locator('#collections-column').boundingBox()
    expect(columnBox).not.toBeNull()
    if (columnBox !== null) {
      expect(columnBox.width).toBeGreaterThan(0)
      expect(columnBox.width).toBeLessThanOrEqual(1440 * 0.4 + 1)
      expect(columnBox.x).toBeLessThan(300)
    }
    const handle = page.getByRole('separator', { name: 'Resize collections column' })
    const valueNow = Number(await handle.getAttribute('aria-valuenow'))
    const valueMin = Number(await handle.getAttribute('aria-valuemin'))
    const valueMax = Number(await handle.getAttribute('aria-valuemax'))
    expect(valueNow).toBeGreaterThanOrEqual(valueMin)
    expect(valueNow).toBeLessThanOrEqual(valueMax)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(1)
  }
})

test('timeline displays and filters all five stored action types', async ({ page }) => {
  const actions = ['created', 'updated', 'deleted', 'read', 'queried']
  await page.route('**/health', (route) => route.fulfill(json({ status: 'healthy' })))
  await page.route('**/.well-known', (route) =>
    route.fulfill(
      json({
        schema_version: 1,
        capabilities: { planning: true, skills: false, files: false, activity_stream: false },
      }),
    ),
  )
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/activity') {
      const action = url.searchParams.get('action')
      const events = actions
        .filter((candidate) => action === null || action === candidate)
        .map((candidate, index) => ({
          ...syntheticEvent,
          id: 900 + index,
          action: candidate,
          snapshot: { id: 901, title: `Historical ${candidate} title` },
        }))
      await route.fulfill(
        json({
          events,
          total: events.length,
          limit: Number(url.searchParams.get('limit') ?? 50),
          offset: Number(url.searchParams.get('offset') ?? 0),
        }),
      )
      return
    }
    await route.fulfill(json({ error: 'Unexpected test request' }, 500))
  })

  const initialRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/activity'
  })
  await page.goto('/#/graph?stream=1')
  const initialRequest = await initialRequestPromise
  await expect(page.getByRole('heading', { name: 'Activity Stream', level: 2 })).toBeVisible()
  const initialUrl = new URL(initialRequest.url())
  expect(initialUrl.searchParams.get('limit')).toBe('20')
  expect(initialUrl.searchParams.get('offset')).toBe('0')
  for (const action of actions) {
    await expect(page.getByText(`${action} memory #901`)).toBeVisible()
  }

  for (const action of actions) {
    const requestPromise = page.waitForRequest((request) => {
      const url = new URL(request.url())
      return url.pathname === '/api/v1/activity' && url.searchParams.get('action') === action
    })
    await page.getByLabel('Action filter').selectOption(action)
    await requestPromise
    await expect(page.getByText(`${action} memory #901`, { exact: true })).toBeVisible()
    for (const other of actions.filter((candidate) => candidate !== action)) {
      await expect(page.getByText(`${other} memory #901`, { exact: true })).toHaveCount(0)
    }
  }
})

test('plan board keeps distinct project names across deep links and delayed lookup', async ({
  page,
}) => {
  const alpha = { ...syntheticProject, id: 1, name: 'Alpha project name' }
  const beta = { ...syntheticProject, id: 2, name: 'Beta project name' }
  const firstPlan = { ...syntheticPlan, id: 55, project_id: 1, title: 'First named plan' }
  const secondPlan = { ...syntheticPlan, id: 56, project_id: 2, title: 'Second named plan' }
  let releaseProjects: (() => void) | undefined
  const gate = new Promise<void>((resolve) => {
    releaseProjects = resolve
  })

  await installBaseApi(page, {
    capabilities: {
      schema_version: 1,
      capabilities: { planning: true, skills: false, files: false, activity_stream: false },
    },
    projects: [alpha, beta],
    plans: [firstPlan, secondPlan],
    taskSummaries: [],
    taskDetails: [],
  })
  await page.route('**/api/v1/projects/*', async (route) => {
    await gate
    const id = Number(new URL(route.request().url()).pathname.split('/').at(-1))
    const project = id === 2 ? beta : alpha
    await route.fulfill(json(project)).catch(() => undefined)
  })

  await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55')
  const header = page.locator('[data-plan-header]')
  await expect(header.getByRole('heading', { name: 'First named plan' })).toBeVisible()
  await expect(header.getByText('Project #1', { exact: true })).toBeVisible()
  releaseProjects?.()
  await expect(header.getByRole('link', { name: 'Alpha project name', exact: true })).toBeVisible()

  await page.goto('/#/graph?node=plan_56&browser=plans&browserId=56')
  await expect(header.getByRole('heading', { name: 'Second named plan' })).toBeVisible()
  await expect(header.getByRole('link', { name: 'Beta project name', exact: true })).toBeVisible()
})

test('plan content survives project lookup failure and names recover on retry', async ({
  page,
}) => {
  let projectsAvailable = false
  await installBaseApi(page, {
    capabilities: {
      schema_version: 1,
      capabilities: { planning: true, skills: false, files: false, activity_stream: false },
    },
    plans: [syntheticPlan],
    taskSummaries: [],
    taskDetails: [],
  })
  await page.route('**/api/v1/projects/1', async (route) => {
    if (!projectsAvailable) {
      await route.fulfill(json({ error: 'Project lookup failed' }, 500))
      return
    }
    await route.fulfill(json(syntheticProject))
  })

  await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55')
  const header = page.locator('[data-plan-header]')
  await expect(header.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
  await expect(header.getByText('Project #1', { exact: true })).toBeVisible()
  await expect(header.getByText('Synthetic plan goal.')).toBeVisible()
  await expect(page.getByText('Project name unavailable')).toBeVisible()

  projectsAvailable = true
  await page.getByRole('button', { name: 'Retry project name' }).click()
  await expect(header.getByRole('link', { name: 'Synthetic project', exact: true })).toBeVisible()
  await expect(header.getByText('Synthetic plan goal.')).toBeVisible()
})

test('clearing a resource selection restores the list from expanded detail', async ({ page }) => {
  await installBaseApi(page, { projects: [syntheticProject] })
  await page.goto('/#/graph?node=project_1&browser=projects')
  await expect(page.getByRole('heading', { name: 'Synthetic project' })).toBeVisible()
  await page.goto('/#/graph?browser=projects')
  await expect(page.locator('[data-resource-list]')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Expand detail' })).toHaveCount(0)
})

test('long unbroken project names wrap in resource details and plan headers', async ({ page }) => {
  const projectName = `Synthetic${'P'.repeat(171)}`
  const project = { ...syntheticProject, name: projectName }
  await installBaseApi(page, {
    capabilities: {
      schema_version: 1,
      capabilities: { planning: true, skills: false, files: false, activity_stream: false },
    },
    projects: [project],
    plans: [{ ...syntheticPlan, project_id: project.id }],
    taskSummaries: [],
    taskDetails: [],
    documents: [],
  })

  const targets = [
    {
      hash: '#/graph?node=plan_55&browser=plans&browserId=55',
      role: 'link' as const,
      container: '[data-plan-header]',
    },
    {
      hash: '#/graph?node=project_1&browser=projects',
      role: 'heading' as const,
      container: '#collections-column',
    },
  ]

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    for (const target of targets) {
      await page.goto(target.hash)
      const scope = page.locator(target.container)
      const name = scope.getByRole(target.role, { name: projectName, exact: true })
      await expect(name).toBeVisible()
      if (width === 1440 && target.container === '#collections-column') {
        // Panel-width stacking: the detail pane already sits at panel
        // width (no resize handle to Home), narrower than any standalone
        // minimum, so wrapping is measured as-is below.
        const detailBox = await page.locator('#collections-column').boundingBox()
        expect(detailBox).not.toBeNull()
        expect(detailBox?.width ?? Number.POSITIVE_INFINITY).toBeLessThan(600)
      }
      const metrics = await name.evaluate((element, selector) => {
        const panel = element.closest(selector)
        if (!panel) throw new Error('Detail panel missing')
        const panelBox = panel.getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(element)
        const rectangles = [...range.getClientRects()]
        return {
          fits: rectangles.every(
            (rect) => rect.left >= panelBox.left - 1 && rect.right <= panelBox.right + 1,
          ),
          lines: rectangles.length,
        }
      }, target.container)
      expect(metrics.fits).toBe(true)
      expect(metrics.lines).toBeGreaterThan(1)
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow).toBeLessThanOrEqual(1)
    }
  }
})

function pagedTasks(tasks: unknown[], url: URL): Record<string, unknown> {
  const limit = Number(url.searchParams.get('limit') ?? 20)
  const offset = Number(url.searchParams.get('offset') ?? 0)
  return { tasks: tasks.slice(offset, offset + limit), total: tasks.length, limit, offset }
}

const manyTasks = Array.from({ length: 205 }, (_, index) => ({
  ...syntheticTaskSummary,
  id: 2001 + index,
  title: `Synthetic board task ${2001 + index}`,
  state: index < 200 ? 'todo' : 'done',
}))

test('plan board collects every summary page before showing a complete board', async ({ page }) => {
  test.setTimeout(60_000)
  let releaseLaterPage: (() => void) | undefined
  const laterPageGate = new Promise<void>((resolve) => {
    releaseLaterPage = resolve
  })
  const requests: URL[] = []
  const plan = { ...syntheticPlan, task_count: 205 }
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [plan],
    taskSummaries: manyTasks,
  })
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname === '/api/v1/tasks' && Number(url.searchParams.get('offset') ?? 0) > 0) {
      await laterPageGate
    }
    await route.fallback()
  })

  const laterPageRequest = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/tasks' && url.searchParams.get('offset') === '100'
  })
  await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55')
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
  await page.getByRole('button', { name: 'Open task board' }).click()
  await laterPageRequest
  await expect(page.getByText('Loading plan tasks…')).toBeVisible()
  await expect(page.locator('[data-plan-board] [data-task-id]')).toHaveCount(0)
  await expect(
    page.locator('[data-plan-header]').getByRole('link', { name: 'Synthetic project' }),
  ).toBeVisible()

  releaseLaterPage?.()
  const board = page.locator('[data-plan-board]')
  await expect(board.locator('[data-task-id]')).toHaveCount(205)
  await expect(
    page.getByRole('region', { name: 'Done', exact: true }).locator('[data-task-id]'),
  ).toHaveCount(5)
  await expect(
    page.getByRole('region', { name: 'To do', exact: true }).locator('[data-task-id]'),
  ).toHaveCount(200)
  await expect(page.getByText('205 total')).toBeVisible()

  const taskRequests = requests.filter((url) => url.pathname === '/api/v1/tasks')
  expect(taskRequests.map((url) => url.searchParams.get('offset'))).toEqual(['0', '100', '200'])
  expect(taskRequests.every((url) => url.searchParams.get('limit') === '100')).toBe(true)
  expect(requests.filter((url) => url.pathname === '/api/v1/projects/1')).toHaveLength(1)
  expect(requests.filter((url) => url.pathname === '/api/v1/projects')).toHaveLength(0)
  expect(requests.some((url) => /^\/api\/v1\/tasks\/\d+$/.test(url.pathname))).toBe(false)
})

const boardFaults = [
  {
    fault: 'http',
    mutate: () => ({ status: 503, body: { error: 'Synthetic later page failure' } }),
  },
  {
    fault: 'duplicate',
    mutate: (body: { tasks: object[] }) => ({
      body: {
        ...body,
        tasks: [
          { ...(body.tasks[0] as { id: number }), id: manyTasks[0]?.id },
          ...body.tasks.slice(1),
        ],
      },
    }),
  },
  { fault: 'empty', mutate: (body: object) => ({ body: { ...body, tasks: [] } }) },
  { fault: 'changed-total', mutate: (body: object) => ({ body: { ...body, total: 204 } }) },
  { fault: 'wrong-offset', mutate: (body: object) => ({ body: { ...body, offset: 0 } }) },
  {
    fault: 'legacy',
    mutate: (body: Record<string, unknown>) => {
      const { limit, ...rest } = body
      void limit
      return { body: rest }
    },
  },
  {
    fault: 'malformed-id',
    mutate: (body: { tasks: object[] }) => ({
      body: { ...body, tasks: [{ ...body.tasks[0], id: 'bad' }, ...body.tasks.slice(1)] },
    }),
  },
] as const

for (const { fault, mutate } of boardFaults) {
  test(`plan board rejects a ${fault} later page and retries from the first page`, async ({
    page,
  }) => {
    test.setTimeout(60_000)
    let faultEnabled = true
    const plan = { ...syntheticPlan, task_count: 205 }
    await installBaseApi(page, {
      projects: [syntheticProject],
      plans: [plan],
      taskSummaries: manyTasks,
    })
    await page.route('**/api/v1/tasks**', async (route) => {
      const url = new URL(route.request().url())
      if (url.pathname !== '/api/v1/tasks') {
        await route.fallback()
        return
      }
      const body = pagedTasks(manyTasks, url)
      const offset = Number(url.searchParams.get('offset') ?? 0)
      if (faultEnabled && offset > 0) {
        const result = mutate(body as never) as {
          status?: number
          body: Record<string, unknown>
        }
        await route.fulfill(json(result.body, result.status ?? 200))
        return
      }
      await route.fulfill(json(body))
    })

    await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55')
    await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
    await page.getByRole('button', { name: 'Open task board' }).click()
    await expect(page.getByText('Could not load tasks')).toBeVisible()
    await expect(page.locator('[data-plan-board] [data-task-id]')).toHaveCount(0)
    if (fault === 'legacy') {
      await expect(page.getByRole('alert')).toContainText('v0.8.0')
    }

    faultEnabled = false
    const retryRequest = page.waitForRequest((request) => {
      const url = new URL(request.url())
      return url.pathname === '/api/v1/tasks' && url.searchParams.get('offset') === '0'
    })
    await page.getByRole('alert').getByRole('button', { name: 'Retry' }).click()
    await retryRequest
    await expect(page.locator('[data-plan-board]').locator('[data-task-id]')).toHaveCount(205)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.getByText('Could not load tasks')).toHaveCount(0)
  })
}

test('plan board keeps the last complete board when a refresh needs a later page', async ({
  page,
}) => {
  test.setTimeout(60_000)
  let failLaterPage = false
  const plan = { ...syntheticPlan, task_count: 205 }
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [plan],
    taskSummaries: manyTasks,
  })
  await page.route('**/api/v1/tasks**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname !== '/api/v1/tasks') {
      await route.fallback()
      return
    }
    if (failLaterPage && Number(url.searchParams.get('offset') ?? 0) > 0) {
      await route.fulfill(json({ error: 'Synthetic refresh page failure' }, 503))
      return
    }
    await route.fulfill(json(pagedTasks(manyTasks, url)))
  })

  await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55')
  await page.getByRole('button', { name: 'Open task board' }).click()
  await expect(page.locator('[data-plan-board]').locator('[data-task-id]')).toHaveCount(205)

  failLaterPage = true
  await page.getByRole('button', { name: 'Refresh board' }).click()
  await expect(page.getByRole('alert')).toContainText('Could not refresh tasks')
  await expect(page.locator('[data-plan-board]').locator('[data-task-id]')).toHaveCount(205)
  await expect(page.getByText(/Showing previous task summaries/)).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Done', exact: true }).locator('[data-task-id]'),
  ).toHaveCount(5)

  failLaterPage = false
  const retryRequest = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/tasks' && url.searchParams.get('offset') === '0'
  })
  await page.getByRole('alert').getByRole('button', { name: 'Retry' }).click()
  await retryRequest
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.locator('[data-plan-board]').locator('[data-task-id]')).toHaveCount(205)
})

test('leaving a plan cancels its pending task pages and does not leak them', async ({ page }) => {
  test.setTimeout(60_000)
  let releaseFirst: (() => void) | undefined
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve
  })
  const firstPlan = { ...syntheticPlan, id: 55, title: 'First pending plan' }
  const secondPlan = { ...syntheticPlan, id: 56, title: 'Second pending plan' }
  const firstTask = { ...syntheticTaskSummary, id: 3001, title: 'First plan pending task' }
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [firstPlan, secondPlan],
    taskSummaries: [firstTask],
  })
  await page.route('**/api/v1/tasks**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname !== '/api/v1/tasks' || url.searchParams.get('plan_id') !== '55') {
      await route.fallback()
      return
    }
    await firstGate
    await route.fulfill(json(pagedTasks([firstTask], url))).catch(() => undefined)
  })

  await page.goto('/#/graph?node=plan_55&browser=plans&browserId=55')
  await expect(page.getByRole('heading', { name: 'First pending plan' })).toBeVisible()
  await page.getByRole('button', { name: 'Open task board' }).click()
  await page.evaluate(() => {
    window.location.hash = '#/graph?node=plan_56&browser=plans&browserId=56'
  })
  await expect(page.getByRole('heading', { name: 'Second pending plan' })).toBeVisible()
  releaseFirst?.()
  await expect(page.getByText('First plan pending task')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Second pending plan' })).toBeVisible()
  await page.getByRole('button', { name: 'Open task board' }).click()
  await expect(page.locator('[data-plan-board]')).toBeVisible()
})

test('project options load late pages for Files and Plans without a reload on paging', async ({
  page,
}) => {
  test.setTimeout(60_000)
  const projects = Array.from({ length: 205 }, (_, index) => ({
    ...syntheticProject,
    id: 1205 - index,
    name: `Synthetic option project ${1205 - index}`,
  }))
  const plan = { ...syntheticPlan, id: 45, title: 'Synthetic option plan', project_id: 1001 }
  const requests: URL[] = []
  await installBaseApi(page, {
    capabilities: {
      schema_version: 1,
      capabilities: { planning: true, files: true, skills: false, activity_stream: false },
    },
    projects,
    plans: [plan],
    files: [syntheticFile],
  })
  await page.route('**/api/v1/**', async (route) => {
    requests.push(new URL(route.request().url()))
    await route.fallback()
  })

  await page.goto('/#/graph?browser=files&project=1001')
  const select = page
    .getByRole('region', { name: 'Browse collections' })
    .getByRole('combobox', { name: 'Project filter', exact: true })
  await openFiltersIfPresent(page)
  await expect(select.getByRole('option')).toHaveCount(206)
  await expect(select.locator('option:checked')).toHaveText('Synthetic option project 1001')
  const optionRequests = () => requests.filter((url) => url.pathname === '/api/v1/projects')
  // The hosted panel's options loader may fetch page 0 twice under the dev
  // strict-effects remount; every page must still load as a set.
  expect([
    ...new Set(
      optionRequests()
        .filter((url) => url.searchParams.get('limit') === '100')
        .map((url) => url.searchParams.get('offset')),
    ),
  ]).toEqual(['0', '100', '200'])

  const before = optionRequests().length
  await openFiltersIfPresent(page)
  await page.getByRole('textbox', { name: 'MIME type filter' }).fill('image/png')
  await page.getByRole('button', { name: 'Apply MIME filter' }).click()
  await expect(page).toHaveURL(/mime=image%2Fpng/)
  expect(optionRequests()).toHaveLength(before)

  await page.goto('/#/graph?browser=plans')
  await expect(
    page
      .getByRole('complementary', { name: 'Collections dock' })
      .getByText('Plans', { exact: true })
      .first(),
  ).toBeVisible()
  await expect(page.getByRole('list', { name: 'Plans' }).getByRole('link').first()).toContainText(
    'Synthetic option plan',
  )
  await expect(
    page.getByRole('list', { name: 'Plans' }).getByText('Synthetic option project 1001'),
  ).toBeVisible()
})

test('documents rejects a page without total and never renders NaN', async ({ page }) => {
  let missingTotal = true
  await installBaseApi(page)
  await page.route('**/api/v1/documents?**', (route) => {
    const url = new URL(route.request().url())
    if (missingTotal) {
      route.fulfill(
        json({
          documents: [{ id: 1, title: 'Synthetic untotalled document' }],
          limit: Number(url.searchParams.get('limit') ?? 20),
          offset: Number(url.searchParams.get('offset') ?? 0),
        }),
      )
      return
    }
    route.fulfill(
      json({
        documents: [{ id: 1, title: 'Synthetic recovered document' }],
        total: 1,
        limit: Number(url.searchParams.get('limit') ?? 20),
        offset: Number(url.searchParams.get('offset') ?? 0),
      }),
    )
  })

  await page.goto('/#/graph?browser=documents')
  const alert = page.getByRole('region', { name: 'Browse collections' }).getByRole('alert')
  await expect(alert).toContainText('Could not load documents')
  await expect(alert).toContainText('v0.8.0')
  await expect(page.getByText(/NaN/)).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Documents' })).toHaveCount(0)

  missingTotal = false
  await alert.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('link', { name: 'Synthetic recovered document' })).toBeVisible()
  await expect(alert).toHaveCount(0)
})

test('documents reports the rendered row count on a short page', async ({ page }) => {
  const shortRows = Array.from({ length: 4 }, (_, index) => ({
    id: 41 + index,
    title: `Synthetic short page document ${41 + index}`,
    document_type: 'text',
    project_id: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
  }))
  await installBaseApi(page)
  await page.route('**/api/v1/documents?**', (route) => {
    const url = new URL(route.request().url())
    route.fulfill(
      json({
        documents: shortRows,
        total: 45,
        limit: Number(url.searchParams.get('limit') ?? 20),
        offset: Number(url.searchParams.get('offset') ?? 0),
      }),
    )
  })

  await page.goto('/#/graph?browser=documents&page=3')
  const list = page.getByRole('list', { name: 'Documents' })
  await expect(list.getByRole('link')).toHaveCount(4)
  await expect(page.getByText('Showing 41–44 of 45')).toBeVisible()
  await expect(page.getByText('Showing 41–45 of 45')).toHaveCount(0)
  await expect(page.getByText(/NaN/)).toHaveCount(0)
})

test('global search loads both sections, See all opens filtered entities, and uses GET only', async ({
  page,
}) => {
  const nonGet: string[] = []
  page.on('request', (request) => {
    const method = request.method()
    if (method !== 'GET') {
      nonGet.push(`${method} ${request.url()}`)
    }
  })

  const globalSearchMemories = [
    ...Array.from({ length: 11 }, (_, index) => ({
      ...syntheticMemory,
      id: 900 + index,
      title: index === 1 ? 'Acme dashboard memory' : `Acme synthetic memory ${index}`,
    })),
    {
      ...syntheticMemory,
      id: 950,
      title: 'Unrelated fixture memory',
      content: 'Contains the acme token only in the body.',
    },
    {
      ...syntheticMemory,
      id: 951,
      title: 'Non-matching memory',
      content: 'Fixture row that should drop out when q is missing.',
    },
  ]

  const globalSearchEntities = [
    ...Array.from({ length: 11 }, (_, index) => ({
      ...syntheticEntity,
      id: 80 + index,
      name: index === 0 ? 'Acme Global entity' : `Acme entity ${index}`,
      created_at:
        index === 0
          ? '2099-01-01T00:00:00Z'
          : `2026-01-${String(index).padStart(2, '0')}T00:00:00Z`,
    })),
    {
      ...syntheticEntity,
      id: 95,
      name: 'Orion Holdings',
      aka: ['Acme Holdings alias'],
      created_at: '2025-06-01T00:00:00Z',
    },
    {
      ...syntheticEntity,
      id: 96,
      name: 'Non-matching entity',
      aka: [],
      created_at: '2025-01-01T00:00:00Z',
    },
  ]

  await installBaseApi(page, {
    memories: globalSearchMemories,
    entities: globalSearchEntities,
  })

  // The old search address lands on the graph with the memories panel
  // filtered; the entities equivalent is the entities panel with q.
  await page.goto('/#/search?q=acme')
  await expect(page.getByRole('region', { name: 'Graph canvas' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Acme dashboard memory/ })).toBeVisible()

  await page.goto('/#/graph?browser=memories?q=acme')
  await expect(page.getByRole('link', { name: /Acme dashboard memory/ })).toBeVisible()

  await page.goto('/#/graph?browser=entities&q=acme')
  await expect(page.getByRole('link', { name: /Acme Global entity/ })).toBeVisible()

  expect(nonGet).toEqual([])
})

test('sidebar keeps Graph reachable on short desktop viewports', async ({ page }) => {
  await installBaseApi(page)
  await page.setViewportSize({ width: 1024, height: 512 })
  await page.goto('/#/dashboard')
  const nav = page.getByRole('navigation', { name: 'Main navigation' })
  await nav.evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  const graphLink = page.getByRole('link', { name: 'Forgetful home' })
  await expect(graphLink).toBeVisible()
  await expect(graphLink).toBeInViewport()
  await graphLink.click()
  await expect(page).toHaveURL(/#\/graph/)
})

test('plan stage round trip preserves the camera and corpus', async ({ page }) => {
  await installBaseApi(page, {
    projects: [syntheticProject],
    plans: [syntheticPlan],
    taskSummaries: [syntheticTaskSummary, syntheticTaskAllSummary],
    taskDetails: [syntheticTaskDetail, syntheticTaskAllDetail],
  })
  await page.route('**/api/v1/graph**', async (route) => {
    const url = new URL(route.request().url())
    const nodes = [
      {
        id: 'plan_55',
        type: 'plan',
        label: 'Synthetic plan',
        data: { id: 55, title: 'Synthetic plan' },
      },
      {
        id: 'task_66',
        type: 'task',
        label: 'Synthetic task',
        data: { id: 66, title: 'Synthetic task', plan_id: 55 },
      },
    ]
    if (url.pathname === '/api/v1/graph/subgraph') {
      await route.fulfill(
        json({
          nodes,
          edges: [{ id: 'e1', source: 'plan_55', target: 'task_66', type: 'plan_task' }],
          meta: {
            center_node_id: 'task_66',
            depth: 1,
            node_types: ['plan', 'task'],
            max_nodes: 100,
            edge_count: 1,
            truncated: false,
          },
        }),
      )
      return
    }
    await route.fulfill(
      json({
        nodes,
        edges: [{ id: 'e1', source: 'plan_55', target: 'task_66', type: 'plan_task' }],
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
          plan_count: 1,
          task_count: 1,
          edge_count: 1,
        },
      }),
    )
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/graph?browser=plans&types=plan,task')
  await page.getByRole('link', { name: /Synthetic plan/ }).click()
  await expect(page.getByRole('heading', { name: 'Synthetic plan' })).toBeVisible()
  const container = page.locator('[data-graph-engine]')
  await expect(container).toHaveAttribute('data-graph-engine', 'stopped', { timeout: 15_000 })
  const cameraBefore = await container.getAttribute('data-graph-camera')
  expect(cameraBefore).not.toBeNull()

  await page.getByRole('button', { name: 'Open task board' }).click()
  await expect(page.locator('[data-plan-stage]')).toBeVisible()
  await expect(page.locator('[data-plan-stage] [data-plan-board]')).toBeVisible()
  await expect(page.locator('canvas')).toBeHidden()

  await page.getByRole('button', { name: 'Close task board' }).click()
  await expect(page.locator('[data-plan-stage]')).toHaveCount(0)
  await expect(page.locator('canvas')).toBeVisible()
  expect(await container.getAttribute('data-graph-camera')).toBe(cameraBefore)
})

test('projects browser wraps search above filters and folds the overflow into a popover', async ({
  page,
}) => {
  await installBaseApi(page, { projects: [syntheticProject] })
  await page.setViewportSize({ width: 1100, height: 800 })
  await page.goto('/#/projects')
  const search = page.getByRole('textbox', { name: 'Search projects by name' })
  await expect(search).toBeVisible()
  // Default pane: search has its own row, the status filter stays
  // inline below it, and the repository filter folds into the
  // popover (opening it by hand still works).
  await expect(page.getByRole('combobox', { name: 'Status filter' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Filters' })).toBeVisible()
  const searchBox = await search.boundingBox()
  expect(searchBox?.width ?? 0).toBeGreaterThanOrEqual(150)
  await expect(page.getByRole('textbox', { name: 'Repository filter' })).toBeHidden()
  await page.getByRole('combobox', { name: 'Status filter' }).selectOption('active')
  await expect(page).toHaveURL(/projectStatus=active/)
  await expect(page.getByText(/Status: Active/)).toBeVisible()
  await page.getByRole('button', { name: 'Filters' }).click()
  await expect(page.getByRole('textbox', { name: 'Repository filter' })).toBeVisible()
  await page.getByRole('button', { name: 'Filters' }).click()
  // Widening the pane to its maximum releases the fold entirely
  // (the resize handle shows once a record is selected).
  await page.setViewportSize({ width: 2100, height: 800 })
  await page.getByRole('separator', { name: 'Resize collections column' }).focus()
  await page.keyboard.press('End')
  await expect(page.getByRole('textbox', { name: 'Repository filter' })).toBeVisible({
    timeout: 10_000,
  })
  await expect(page.getByRole('button', { name: 'Filters' })).toHaveCount(0)
})

test('hosted memories browser keeps search usable in a squashed column', async ({ page }) => {
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem(
        'forgetful-ui.graph-layout',
        JSON.stringify({
          version: 2,
          leftOpen: true,
          leftWidth: 280,
          rightWidth: 300,
          streamOpen: false,
          streamPct: 50,
          inViewOpen: false,
        }),
      )
    } catch {
      // Storage unavailable: the default column width applies.
    }
  })
  await installBaseApi(page, { projects: [syntheticProject], memories: [syntheticMemory] })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/graph?browser=memories')
  const search = page.getByRole('textbox', { name: 'Search memories' })
  await expect(search).toBeVisible({ timeout: 15_000 })
  const searchBox = await search.boundingBox()
  expect(searchBox?.width ?? 0).toBeGreaterThanOrEqual(150)
  await expect(page.getByRole('button', { name: 'Filters' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Project filter' })).toBeHidden()
  await page.getByRole('button', { name: 'Filters' }).click()
  await expect(page.getByRole('combobox', { name: 'Project filter' })).toBeVisible()
  // The open popover stays inside the bar's own bounds at this
  // squashed width: anchored to the toggle on the left side of
  // the row it used to spill past the column's left edge.
  const barBox = await page.locator('[data-browser-controls]').boundingBox()
  const popoverBox = await page.getByRole('dialog', { name: 'Filters' }).boundingBox()
  if (!barBox || !popoverBox) throw new Error('Missing bar or popover box')
  expect(popoverBox.x).toBeGreaterThanOrEqual(barBox.x - 1)
  expect(popoverBox.x + popoverBox.width).toBeLessThanOrEqual(barBox.x + barBox.width + 1)
})

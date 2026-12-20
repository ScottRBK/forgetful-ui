import { expect, type Page, test } from '@playwright/test'

const json = (body: unknown, status = 200) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(body),
})

const sessionCard = {
  id: 5,
  title: 'Deep work session',
  cwd: '/work/project',
  source_updated_at: '2026-01-02T00:00:00Z',
  agent: 'codex-agent',
  project_ids: [7],
  prompt_preview: 'Fix the thing',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

const sessionDetail = {
  id: 5,
  protocol_version: 1,
  source: { namespace: 'local-store', agent_name: 'codex-agent', agent_version: '1.2' },
  info: { sessionId: 'native-5', cwd: '/work/project', title: 'Deep work session' },
  project_ids: [7],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

const records = [
  {
    id: 101,
    session_id: 5,
    stream_id: 'stream-1',
    record_id: 'r1',
    kind: 'prompt',
    payload: { prompt: [{ type: 'text', text: 'Do the thing' }] },
    sequence: 0,
    occurred_at: '2026-01-01T00:01:00Z',
    request_id: 'req-1',
    recorded_at: '2026-01-01T00:01:01Z',
  },
  {
    id: 102,
    session_id: 5,
    stream_id: 'stream-1',
    record_id: 'r2',
    kind: 'update',
    payload: {
      sessionId: 'native-5',
      update: {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'Working on it' },
      },
    },
    sequence: 1,
    occurred_at: '2026-01-01T00:02:00Z',
    request_id: 'req-1',
    recorded_at: '2026-01-01T00:02:01Z',
  },
]

async function installApi(page: Page, sessionsEnabled: boolean) {
  const requests: string[] = []
  page.on('request', (request) => requests.push(new URL(request.url()).pathname))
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
          sessions: sessionsEnabled,
        },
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
        json({ projects: [{ id: 7, name: 'Synthetic project' }], total: 1, limit: 100, offset: 0 }),
      )
      return
    }
    if (url.pathname === '/api/v1/projects/7') {
      await route.fulfill(json({ id: 7, name: 'Synthetic project', project_type: 'development' }))
      return
    }
    if (url.pathname === '/api/v1/sessions') {
      await route.fulfill(json({ sessions: [sessionCard], total: 25, limit: 20, offset: 0 }))
      return
    }
    if (url.pathname === '/api/v1/sessions/5') {
      await route.fulfill(json(sessionDetail))
      return
    }
    if (url.pathname === '/api/v1/sessions/5/records') {
      await route.fulfill(json({ records, next_cursor: null }))
      return
    }
    await route.fulfill(json({ error: 'unexpected test request' }, 500))
  })
  return requests
}

test('lists sessions with the server total and shows records in order on detail', async ({
  page,
}) => {
  await installApi(page, true)
  await page.goto('/#/sessions')
  await expect(page.getByText('Deep work session')).toBeVisible()
  await expect(page.getByText('25 total')).toBeVisible()
  await page.getByRole('link', { name: /Deep work session/ }).click()
  await expect(page.getByText('Do the thing', { exact: true })).toBeVisible()
  await expect(page.getByText('Working on it', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /Project #7/ })).toBeVisible()
})

test('shows no sessions surface and issues no session requests when disabled', async ({ page }) => {
  const requests = await installApi(page, false)
  await page.goto('/#/sessions')
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sessions' })).toHaveCount(0)
  await page.waitForTimeout(300)
  expect(requests.filter((path) => path.startsWith('/api/v1/sessions'))).toHaveLength(0)
})

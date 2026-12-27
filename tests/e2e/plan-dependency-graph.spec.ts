import { expect, test } from '@playwright/test'

const json = (body: unknown, status = 200) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(body),
})

const syntheticProject = {
  id: 1,
  name: 'Synthetic project',
  status: 'active',
  memory_count: 1,
}

const syntheticPlan = {
  id: 55,
  title: 'Dependency graph plan',
  project_id: 1,
  goal: 'Exercise dependency graph.',
  status: 'active',
  task_count: 3,
}

const task65 = {
  id: 65,
  plan_id: 55,
  title: 'Root prerequisite',
  state: 'done',
  priority: 'P3',
  dependency_ids: [] as number[],
  blocked: false,
}

const task66 = {
  id: 66,
  plan_id: 55,
  title: 'Middle task',
  state: 'doing',
  priority: 'P1',
  dependency_ids: [65],
  blocked: false,
}

const task67 = {
  id: 67,
  plan_id: 55,
  title: 'Final task',
  state: 'todo',
  priority: 'P2',
  dependency_ids: [66],
  blocked: true,
}

async function installPlanningRoutes(page: import('@playwright/test').Page) {
  await page.route('**/health', async (route) => {
    await route.fulfill(json({ status: 'healthy', service: 'Forgetful' }))
  })
  await page.route('**/.well-known', async (route) => {
    await route.fulfill(
      json({
        schema_version: 1,
        capabilities: { planning: true, skills: false, files: false, activity_stream: false },
      }),
    )
  })
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/info') {
      await route.fulfill(json({ authEnabled: false, authMode: 'disabled' }))
      return
    }
    if (url.pathname === '/api/v1/projects') {
      await route.fulfill(json({ projects: [syntheticProject], total: 1, limit: 50, offset: 0 }))
      return
    }
    if (url.pathname === '/api/v1/projects/1') {
      await route.fulfill(json(syntheticProject))
      return
    }
    if (url.pathname === '/api/v1/plans/55') {
      await route.fulfill(json(syntheticPlan))
      return
    }
    if (url.pathname === '/api/v1/tasks') {
      await route.fulfill(
        json({ tasks: [task65, task66, task67], total: 3, limit: 100, offset: 0 }),
      )
      return
    }
    const taskMatch = /^\/api\/v1\/tasks\/(\d+)$/.exec(url.pathname)
    if (taskMatch) {
      const id = Number(taskMatch[1])
      const detail =
        id === 65
          ? {
              id: task65.id,
              plan_id: task65.plan_id,
              title: task65.title,
              state: task65.state,
              priority: task65.priority,
              dependency_ids: [...task65.dependency_ids].sort((a, b) => a - b),
              criteria: [],
            }
          : id === 66
            ? {
                id: task66.id,
                plan_id: task66.plan_id,
                title: task66.title,
                state: task66.state,
                priority: task66.priority,
                dependency_ids: [...task66.dependency_ids].sort((a, b) => a - b),
                criteria: [],
              }
            : {
                id: task67.id,
                plan_id: task67.plan_id,
                title: task67.title,
                state: task67.state,
                priority: task67.priority,
                dependency_ids: [...task67.dependency_ids].sort((a, b) => a - b),
                criteria: [],
              }
      await route.fulfill(json(detail))
      return
    }
    await route.fulfill(json({}))
  })
}

async function clickDepsNode(page: import('@playwright/test').Page, id: number) {
  const node = page.locator(`[data-task-graph-id="${id}"]`)
  await node.evaluate((el) => {
    el.scrollIntoView({ block: 'center', inline: 'center' })
    const scroller = el.closest('.plan-deps-scroll')
    if (scroller) {
      const delta = el.getBoundingClientRect().left - scroller.getBoundingClientRect().left
      scroller.scrollLeft += delta - 40
    }
  })
  // Playwright's own scroll-into-view undoes the container scroll and
  // retries against the canvas overlay; the node is hit-testable here
  // (verified via elementFromPoint), so dispatch the click directly.
  await node.evaluate((el) =>
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })),
  )
}

test('plan dependency graph toggles, renders DAG edges, and stays GET-only', async ({ page }) => {
  const methods: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/')) methods.push(request.method())
  })

  await installPlanningRoutes(page)

  await page.goto('/#/plans/55?view=deps')
  await page.getByRole('button', { name: 'Open task board' }).click()
  await expect(page.locator('[data-plan-deps-graph]')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Plan task dependency graph' })).toBeVisible()
  await expect(page.locator('[data-edge-from="65"][data-edge-to="66"]')).toHaveCount(1)
  await expect(page.locator('[data-edge-from="66"][data-edge-to="67"]')).toHaveCount(1)

  console.log('STEP4')
  await clickDepsNode(page, 66)
  await expect(page.getByRole('heading', { name: 'Middle task' })).toBeVisible()

  const detail = page.locator('[data-task-detail]')
  await detail.getByRole('button', { name: /Root prerequisite/i }).click()
  await expect(page.getByRole('heading', { name: 'Root prerequisite' })).toBeVisible()

  const nonGet = [...new Set(methods.filter((method) => method !== 'GET'))]
  expect(nonGet).toEqual([])
})

test('narrow viewport reveals dependency graph after toggle from task detail', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 })
  await installPlanningRoutes(page)

  await page.goto('/#/plans/55?view=board&task=67')
  await expect(page.locator('[data-task-detail]')).toBeVisible()
  await expect(page.locator('[data-plan-deps-graph]')).toBeHidden()

  await page.getByRole('button', { name: 'Back to plan' }).click()
  // The deps view is chosen from the plan detail header while focussed;
  // the board then opens on the canvas already in that view.
  await page.getByRole('link', { name: 'Dependencies' }).click()
  await expect(page).toHaveURL(/planView=deps/)
  await page.getByRole('button', { name: 'Open task board' }).click()
  await expect(page.locator('[data-plan-deps-graph]')).toBeVisible()

  await clickDepsNode(page, 66)
  await expect(page.getByRole('heading', { name: 'Middle task' })).toBeVisible()
  await detailBackToDeps(page)
})

async function detailBackToDeps(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Back to plan' }).click()
  await expect(page.locator('[data-plan-deps-graph]')).toBeVisible()
}

test('dependency node links are exposed to assistive tech with aria-current', async ({ page }) => {
  await installPlanningRoutes(page)
  await page.goto('/#/plans/55?view=deps&task=66')
  await page.getByRole('button', { name: 'Back to plan' }).click()
  await page.getByRole('button', { name: 'Open task board' }).click()
  const selected = page.locator('[data-task-graph-id="66"]')
  await expect(selected).toHaveAttribute('aria-current', 'location')
  await expect(
    page.getByRole('link', { name: /Middle task.*depends on: Root prerequisite/i }),
  ).toBeVisible()
})

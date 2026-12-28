import { useEffect, useId, useRef, useState } from 'react'
import { getPlan, getProject, getTask, listPlans, listTasks } from '../../api/client'
import type { PlanRecord, TaskDetailRecord, TaskSummaryRecord } from '../../api/types'
import { DetailField } from '../../components/DetailField'
import { EmptyPanel, ErrorPanel } from '../../components/Feedback'
import { OutOfRangePanel } from '../../components/OutOfRangePanel'
import { PaginationBar } from '../../components/PaginationBar'
import PlanDependencyGraph from '../../components/PlanDependencyGraph'
import { PlanCreateForm, PlanDelete, PlanEditor } from '../../components/PlanWrite'
import { ProjectSelectView } from '../../components/ProjectSelect'
import {
  TaskClaim,
  TaskCreateForm,
  TaskDelete,
  TaskDependencies,
  TaskEditor,
  TaskTransition,
} from '../../components/TaskWrite'
import { type ApiDataState, useApiData } from '../../hooks/useApiData'
import { type CapabilityState, featureState } from '../../hooks/useCapabilities'
import { useIdTitles } from '../../hooks/useIdTitles'
import { useProjectOptions } from '../../hooks/useProjectOptions'
import { useResizablePane } from '../../hooks/useResizablePane'
import { useWriteMode } from '../../hooks/useWriteMode'
import { formatDate } from '../../lib/format'
import { downstreamDependentIds } from '../../lib/planDependencyGraph'
import {
  collectResourcePages,
  RESOURCE_PAGE_SIZE,
  resourceOffset,
  resourceTotalPages,
} from '../../lib/resourcePages'
import type { PlansRoute } from '../../router'
import { memoriesHref, navigate, plansHref, projectsHref } from '../../router'
import { PlanningUnknownNotice } from './columns'

export function PlansList({
  route,
  canRead,
  unknownPlanning,
  retryCapabilities,
  writesAdvertised = false,
}: {
  route: PlansRoute
  canRead: boolean
  unknownPlanning: boolean
  retryCapabilities: () => void
  writesAdvertised?: boolean
}) {
  const writeModeList = useWriteMode(writesAdvertised)
  const [showCreate, setShowCreate] = useState(false)
  const projectsQuery = useProjectOptions(canRead)
  const projects = projectsQuery.state.status === 'ready' ? projectsQuery.state.data.projects : []
  const projectNameFor = (projectId: number): string =>
    projects.find((project) => project.id === projectId)?.name ?? `Project #${projectId}`
  const offset = resourceOffset(route.page, RESOURCE_PAGE_SIZE)
  const list = useApiData(
    `plans-${route.page}-${route.projectId ?? ''}-${route.status ?? ''}`,
    (signal) =>
      listPlans(
        {
          projectId: route.projectId,
          status: route.status,
          limit: RESOURCE_PAGE_SIZE,
          offset,
        },
        signal,
      ),
    canRead,
  )
  const plans = list.state.status === 'ready' ? list.state.data.plans : []
  const total = list.state.status === 'ready' ? list.state.data.total : 0
  const totalPages = resourceTotalPages(total, RESOURCE_PAGE_SIZE)

  function updateRoute(params: { projectId?: number | null; status?: string | null }) {
    navigate(
      plansHref({
        projectId: params.projectId === undefined ? route.projectId : params.projectId,
        status: params.status === undefined ? route.status : params.status,
      }),
    )
  }

  return (
    <div className="space-y-3 p-4 sm:p-5">
      {unknownPlanning && <PlanningUnknownNotice onRetry={retryCapabilities} />}
      <section className="panel-raised min-w-0 overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
            Plans
          </h2>
          {list.state.status === 'ready' && (
            <span className="text-[10px] text-muted">{list.state.data.total} total</span>
          )}
          {writeModeList && !showCreate && (
            <button type="button" className="btn-compact" onClick={() => setShowCreate(true)}>
              New plan
            </button>
          )}
        </div>
        {writeModeList && showCreate && (
          <div className="border-b border-line px-3 py-2.5">
            <PlanCreateForm
              onCreated={(result) => navigate(plansHref({ planId: result.id }))}
              onWriteRefused={() => undefined}
            />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2.5">
          <ProjectSelectView
            value={route.projectId}
            onChange={(projectId) => updateRoute({ projectId })}
            projects={projects}
            loading={projectsQuery.state.status === 'loading'}
            error={projectsQuery.state.status === 'error' ? projectsQuery.state.message : null}
            onRetry={projectsQuery.retry}
          />
          <label htmlFor="plan-status-filter" className="sr-only">
            Plan status filter
          </label>
          <select
            id="plan-status-filter"
            aria-label="Plan status filter"
            value={route.status ?? ''}
            onChange={(event) => updateRoute({ status: event.target.value || null })}
            className="field"
          >
            <option value="">Any status</option>
            <option value="draft">Draft</option>
            <option value="active">Active</option>
            <option value="completed">Completed</option>
            <option value="archived">Archived</option>
          </select>
        </div>
        {list.state.status === 'loading' && (
          <p className="p-4 text-[12px] text-muted">Loading plans…</p>
        )}
        {list.state.status === 'error' && (
          <ErrorPanel
            title="Could not load plans"
            message={list.state.message}
            onRetry={list.retry}
          />
        )}
        {list.state.status === 'ready' &&
          plans.length === 0 &&
          (total > 0 ? (
            <OutOfRangePanel
              page={route.page}
              totalPages={totalPages}
              itemName="plans"
              firstHref={plansHref({ projectId: route.projectId, status: route.status })}
              lastHref={plansHref({
                page: totalPages,
                projectId: route.projectId,
                status: route.status,
              })}
            />
          ) : (
            <EmptyPanel title="No plans found">
              <p>Try a different project or status filter.</p>
            </EmptyPanel>
          ))}
        {plans.length > 0 && (
          <ul aria-label="Plans" className="divide-y divide-line">
            {plans.map((plan) => (
              <li key={plan.id}>
                <a
                  href={plansHref({
                    planId: plan.id,
                    page: route.page,
                    projectId: route.projectId,
                    status: route.status,
                  })}
                  data-resource-id={plan.id}
                  className="block px-4 py-2.5 hover:bg-canvas/70"
                >
                  <span className="block truncate text-[12.5px] font-medium text-ink">
                    {plan.title}
                  </span>
                  <span className="mt-0.5 flex flex-wrap gap-1.5 text-[10px] text-muted">
                    <span>{plan.status ?? 'unknown'}</span>
                    <span className="max-w-full truncate">{projectNameFor(plan.project_id)}</span>
                    <span>{plan.task_count ?? 0} tasks</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
        {plans.length > 0 && (
          <PaginationBar
            page={route.page}
            totalPages={totalPages}
            total={total}
            limit={RESOURCE_PAGE_SIZE}
            received={plans.length}
            label="Plan"
            hrefForPage={(page) =>
              plansHref({
                page,
                projectId: route.projectId,
                status: route.status,
              })
            }
          />
        )}
      </section>
    </div>
  )
}

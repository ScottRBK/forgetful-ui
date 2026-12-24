import { useEffect, useId, useRef, useState } from 'react'
import { getPlan, getProject, getTask, listPlans, listTasks } from '../api/client'
import type { PlanRecord, TaskDetailRecord, TaskSummaryRecord } from '../api/types'
import { DetailField } from '../components/DetailField'
import { EmptyPanel, ErrorPanel } from '../components/Feedback'
import { OutOfRangePanel } from '../components/OutOfRangePanel'
import { PaginationBar } from '../components/PaginationBar'
import PlanDependencyGraph from '../components/PlanDependencyGraph'
import { PlanCreateForm, PlanDelete, PlanEditor } from '../components/PlanWrite'
import { ProjectSelectView } from '../components/ProjectSelect'
import {
  TaskClaim,
  TaskCreateForm,
  TaskDelete,
  TaskDependencies,
  TaskEditor,
  TaskTransition,
} from '../components/TaskWrite'
import { type ApiDataState, useApiData } from '../hooks/useApiData'
import { type CapabilityState, featureState } from '../hooks/useCapabilities'
import { useIdTitles } from '../hooks/useIdTitles'
import { useProjectOptions } from '../hooks/useProjectOptions'
import { useResizablePane } from '../hooks/useResizablePane'
import { useWriteMode } from '../hooks/useWriteMode'
import { formatDate } from '../lib/format'
import { downstreamDependentIds } from '../lib/planDependencyGraph'
import {
  collectResourcePages,
  RESOURCE_PAGE_SIZE,
  resourceOffset,
  resourceTotalPages,
} from '../lib/resourcePages'
import type { PlansRoute } from '../router'
import { memoriesHref, navigate, plansHref, projectsHref } from '../router'

import { PlanBoard } from './plans/board'
import { TaskDetailContent } from './plans/detail'
import { PlansList } from './plans/list'

export default function PlansScreen({
  route,
  capabilities,
  retryCapabilities,
  writesAdvertised = false,
}: {
  route: PlansRoute
  capabilities: CapabilityState
  retryCapabilities: () => void
  writesAdvertised?: boolean
}) {
  const planning = featureState(capabilities, 'planning')
  const canRead = planning === 'enabled' || planning === 'unknown'
  const unknownPlanning = planning === 'unknown'

  if (planning === 'loading') {
    return <div className="p-4 text-[12px] text-muted">Checking planning availability…</div>
  }
  if (planning === 'disabled') {
    return (
      <div className="p-4 sm:p-5">
        <div className="rounded-md border border-line bg-panel p-5">
          <p className="text-[14px] font-semibold text-ink">Planning is unavailable</p>
          <p className="mt-2 max-w-lg text-[12px] text-muted">
            This instance reports planning as disabled. Plans and tasks were not requested.
          </p>
        </div>
      </div>
    )
  }

  if (route.planId !== null) {
    return (
      <PlanBoard
        key={route.planId}
        route={route}
        planId={route.planId}
        canRead={canRead}
        unknownPlanning={unknownPlanning}
        retryCapabilities={retryCapabilities}
        writesAdvertised={writesAdvertised}
      />
    )
  }

  return (
    <PlansList
      route={route}
      canRead={canRead}
      unknownPlanning={unknownPlanning}
      retryCapabilities={retryCapabilities}
      writesAdvertised={writesAdvertised}
    />
  )
}

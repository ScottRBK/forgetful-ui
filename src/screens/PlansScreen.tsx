import { type CapabilityState, featureState } from '../hooks/useCapabilities'
import type { PlansRoute } from '../router'
import type { RecordCreatedHandler } from './graph/state'

/** Cross-plan warning variant: 'b' (default) drops plan ids from the copy; 'a' keeps the numbers and states the limit plainly. Switch by changing this one line. */
import { PlansList } from './plans/list'

export default function PlansScreen({
  route,
  capabilities,
  retryCapabilities,
  writesAdvertised = false,
  onRecordCreated,
}: {
  route: PlansRoute
  capabilities: CapabilityState
  retryCapabilities: () => void
  writesAdvertised?: boolean
  onRecordCreated?: RecordCreatedHandler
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

  return (
    <>
      <PlansList
        route={route}
        canRead={canRead}
        unknownPlanning={unknownPlanning}
        retryCapabilities={retryCapabilities}
        writesAdvertised={writesAdvertised}
        onRecordCreated={onRecordCreated}
      />
    </>
  )
}

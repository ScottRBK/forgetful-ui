import type { GraphNodeRecord } from '../api/types'
import { graphHref } from '../router'
import { asNumber } from './format'
import { parseGraphNodeId } from './graphStyle'

export type GraphNodeScreenLink = { href: string; label: string }

/**
 * The inspector's record link (restored PR #8 affordance): instead of
 * navigating to a per-type page, it opens the graph focused on the
 * record with its collection panel open on it.
 */
export function graphNodeHref(node: GraphNodeRecord): GraphNodeScreenLink | null {
  const parsed = parseGraphNodeId(node.id)
  if (parsed === null || parsed.type !== node.type) return null
  const numericId = parsed.id

  switch (parsed.type) {
    case 'memory':
      return {
        href: graphHref({
          focus: { type: 'memory', id: numericId },
          browser: 'memories',
        }),
        label: 'Open in Memories',
      }
    case 'entity':
      return {
        href: graphHref({
          focus: { type: 'entity', id: numericId },
          browser: 'entities',
        }),
        label: 'Open in Entities',
      }
    case 'project':
      return {
        href: graphHref({
          focus: { type: 'project', id: numericId },
          browser: 'projects',
        }),
        label: 'Open in Projects',
      }
    case 'plan':
      return {
        href: graphHref({
          focus: { type: 'plan', id: numericId },
          browser: 'plans',
          browserId: numericId,
        }),
        label: 'Open in Plans',
      }
    case 'task': {
      const planId = asNumber(node.data.plan_id)
      if (planId === null) return null
      return {
        href: graphHref({
          focus: { type: 'task', id: numericId },
          browser: 'plans',
          browserId: planId,
        }),
        label: 'Open in Plans',
      }
    }
    case 'document':
      return {
        href: graphHref({
          focus: { type: 'document', id: numericId },
          browser: 'documents',
        }),
        label: 'Open in Documents',
      }
    case 'code_artifact':
      return {
        href: graphHref({
          focus: { type: 'code_artifact', id: numericId },
          browser: 'code',
        }),
        label: 'Open in Code',
      }
    case 'file':
      return {
        href: graphHref({
          focus: { type: 'file', id: numericId },
          browser: 'files',
        }),
        label: 'Open in Files',
      }
    case 'skill':
      return {
        href: graphHref({
          focus: { type: 'skill', id: numericId },
          browser: 'skills',
        }),
        label: 'Open in Skills',
      }
    default:
      return null
  }
}

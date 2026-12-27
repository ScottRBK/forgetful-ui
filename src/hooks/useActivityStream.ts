import { useEffect, useRef, useState } from 'react'
import { activityStreamUrl } from '../api/client'
import type { ActivityStreamFrame } from '../api/types'

export type ActivityStreamStatus =
  | 'disabled'
  | 'paused'
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | 'closed'

export interface UseActivityStreamParams {
  enabled: boolean
  paused: boolean
  entityType?: string
  action?: string
  retryNonce?: number
  onEvent: (event: ActivityStreamFrame) => void
  onGap?: () => void
  /** Fires whenever a new EventSource connection opens (initial, resume, reconnect). */
  onSubscribe?: () => void
}

export function useActivityStream({
  enabled,
  paused,
  entityType,
  action,
  retryNonce = 0,
  onEvent,
  onGap,
  onSubscribe,
}: UseActivityStreamParams): ActivityStreamStatus {
  const [status, setStatus] = useState<ActivityStreamStatus>(
    !enabled ? 'disabled' : paused ? 'paused' : 'connecting',
  )
  const onEventRef = useRef(onEvent)
  const onGapRef = useRef(onGap)
  const onSubscribeRef = useRef(onSubscribe)
  onEventRef.current = onEvent
  onGapRef.current = onGap
  onSubscribeRef.current = onSubscribe

  // biome-ignore lint/correctness/useExhaustiveDependencies: retryNonce forces a fresh EventSource subscription
  useEffect(() => {
    if (!enabled || paused || typeof EventSource === 'undefined') {
      setStatus(!enabled ? 'disabled' : 'paused')
      return
    }

    setStatus('connecting')
    const lastSeqRef = { current: null as number | null }
    const seenSeqRef = { current: new Set<number>() }
    // The server assigns seq before applying entity_type / action filters, so a
    // filtered stream legitimately skips sequence numbers. Only detect gaps on
    // unfiltered streams where every event is delivered.
    const isFiltered = Boolean(entityType || action)
    const url = activityStreamUrl({ entityType, action })
    const source = new EventSource(url)

    const handleOpen = () => {
      seenSeqRef.current.clear()
      lastSeqRef.current = null
      setStatus('live')
      onSubscribeRef.current?.()
    }

    const handleError = () => {
      if (source.readyState === EventSource.CLOSED) {
        setStatus('closed')
        return
      }
      setStatus('reconnecting')
    }

    const handleActivity = (message: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(message.data) as ActivityStreamFrame
        if (typeof parsed.seq !== 'number') return
        if (seenSeqRef.current.has(parsed.seq)) return
        seenSeqRef.current.add(parsed.seq)
        if (!isFiltered && lastSeqRef.current !== null && parsed.seq > lastSeqRef.current + 1) {
          onGapRef.current?.()
        }
        lastSeqRef.current = parsed.seq
        onEventRef.current(parsed)
      } catch {
        // Ignore malformed SSE frames.
      }
    }

    source.addEventListener('open', handleOpen)
    source.addEventListener('error', handleError)
    source.addEventListener('activity', handleActivity)

    return () => {
      source.removeEventListener('open', handleOpen)
      source.removeEventListener('error', handleError)
      source.removeEventListener('activity', handleActivity)
      source.close()
    }
  }, [enabled, paused, entityType, action, retryNonce])

  return status
}

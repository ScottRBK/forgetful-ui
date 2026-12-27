import { vi } from 'vitest'

type Listener = (event: Event) => void

export interface MockEventSourceInstance {
  url: string
  closed: boolean
  readyState: number
  addEventListener: (type: string, listener: Listener) => void
  removeEventListener: (type: string, listener: Listener) => void
  close: () => void
  dispatch: (type: string, data?: string) => void
  dispatchError: (readyState?: number) => void
}

let instances: MockEventSourceInstance[] = []

export function installEventSourceMock(): {
  instances: MockEventSourceInstance[]
  last: () => MockEventSourceInstance | undefined
} {
  instances = []

  class MockEventSource {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    static readonly CLOSED = 2

    url: string
    closed = false
    readyState = MockEventSource.CONNECTING
    private readonly listeners = new Map<string, Set<Listener>>()

    constructor(url: string) {
      this.url = url
      const instance: MockEventSourceInstance = {
        url,
        closed: false,
        readyState: MockEventSource.CONNECTING,
        addEventListener: (type, listener) => {
          let bucket = this.listeners.get(type)
          if (!bucket) {
            bucket = new Set()
            this.listeners.set(type, bucket)
          }
          bucket.add(listener)
        },
        removeEventListener: (type, listener) => {
          this.listeners.get(type)?.delete(listener)
        },
        close: () => {
          this.closed = true
          this.readyState = MockEventSource.CLOSED
          instance.closed = true
          instance.readyState = MockEventSource.CLOSED
        },
        dispatch: (type, data) => {
          if (type === 'open') {
            this.readyState = MockEventSource.OPEN
            instance.readyState = MockEventSource.OPEN
          }
          const event = new MessageEvent(type, { data })
          const bucket = this.listeners.get(type)
          if (!bucket) return
          for (const listener of bucket) {
            listener(event)
          }
        },
        dispatchError: (readyState = MockEventSource.CONNECTING) => {
          this.readyState = readyState
          instance.readyState = readyState
          const bucket = this.listeners.get('error')
          if (!bucket) return
          const event = new Event('error')
          for (const listener of bucket) {
            listener(event)
          }
        },
      }
      instances.push(instance)
      Object.assign(this, instance)
    }
  }

  vi.stubGlobal('EventSource', MockEventSource)
  return {
    get instances() {
      return instances
    },
    last() {
      return instances.at(-1)
    },
  }
}

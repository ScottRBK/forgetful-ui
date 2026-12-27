import { computeLayoutPositions, type LayoutLinkInput, type LayoutNodeInput } from './graphLayout'

interface LayoutRequest {
  nodes: LayoutNodeInput[]
  links: LayoutLinkInput[]
  ticks?: number
  spread?: boolean
}

self.onmessage = (event: MessageEvent<LayoutRequest>) => {
  const { nodes, links, ticks, spread } = event.data
  const positions = computeLayoutPositions(nodes, links, ticks, { spread })
  const entries = [...positions.entries()].map(([id, pos]) => ({ id, x: pos.x, y: pos.y }))
  self.postMessage(entries)
}

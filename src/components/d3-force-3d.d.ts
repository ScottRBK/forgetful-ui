declare module 'd3-force-3d' {
  export interface ForceSimulationNode {
    id?: string | number
    x?: number
    y?: number
    z?: number
    vx?: number
    vy?: number
    vz?: number
    fx?: number
    fy?: number
    fz?: number
    [key: string]: unknown
  }

  export interface ForceSimulation<N extends ForceSimulationNode> {
    force(name: string, force: unknown): this
    stop(): this
    tick(iterations?: number): this
    nodes(): N[]
  }

  export function forceSimulation<N extends ForceSimulationNode>(nodes?: N[]): ForceSimulation<N>

  export interface ForceLink<N, L> {
    id(accessor: (node: N) => string): this
    distance(distance: number): this
    strength(strength: number): this
  }

  export function forceLink<N extends ForceSimulationNode, L>(links?: L[]): ForceLink<N, L>

  export interface ForceManyBody<N extends ForceSimulationNode> {
    strength(strength: number): this
  }

  export function forceManyBody<N extends ForceSimulationNode>(): ForceManyBody<N>

  export function forceCenter<N extends ForceSimulationNode>(x?: number, y?: number): unknown

  export interface ForceCollide<N extends ForceSimulationNode> {
    radius(radius: number): this
  }

  export function forceCollide<N extends ForceSimulationNode>(): ForceCollide<N>
}

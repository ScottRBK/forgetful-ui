/** SVG path point sampler for geometry regression tests only (not used in production). */

export function sampleSvgPathPoints(d: string, samplesPerSegment = 40): { x: number; y: number }[] {
  const tokens =
    d.match(/[MLCQZmlcqz]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.map((token) => token.trim()) ?? []
  const points: { x: number; y: number }[] = []
  let i = 0
  let cmd = ''
  let cx = 0
  let cy = 0

  const readNumber = (): number => {
    const token = tokens[i]
    i += 1
    return token !== undefined ? Number(token) : 0
  }

  const sampleLine = (x0: number, y0: number, x1: number, y1: number) => {
    const start = points.length
    for (let s = 0; s <= samplesPerSegment; s += 1) {
      const t = s / samplesPerSegment
      points.push({ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t })
    }
    if (start > 0) points.splice(start, 1)
  }

  const sampleCubic = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    x3: number,
    y3: number,
  ) => {
    const start = points.length
    for (let s = 0; s <= samplesPerSegment; s += 1) {
      const t = s / samplesPerSegment
      const mt = 1 - t
      const x = mt * mt * mt * x0 + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3
      const y = mt * mt * mt * y0 + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3
      points.push({ x, y })
    }
    if (start > 0) points.splice(start, 1)
  }

  const sampleQuad = (x0: number, y0: number, x1: number, y1: number, x2: number, y2: number) => {
    const start = points.length
    for (let s = 0; s <= samplesPerSegment; s += 1) {
      const t = s / samplesPerSegment
      const mt = 1 - t
      const x = mt * mt * x0 + 2 * mt * t * x1 + t * t * x2
      const y = mt * mt * y0 + 2 * mt * t * y1 + t * t * y2
      points.push({ x, y })
    }
    if (start > 0) points.splice(start, 1)
  }

  while (i < tokens.length) {
    const token = tokens[i]
    if (token === undefined) break
    if (/^[MLCQZ]$/i.test(token)) {
      cmd = token.toUpperCase()
      i += 1
      continue
    }
    if (!cmd) {
      i += 1
      continue
    }
    if (cmd === 'M') {
      cx = readNumber()
      cy = readNumber()
      points.push({ x: cx, y: cy })
      cmd = 'L'
      continue
    }
    if (cmd === 'L') {
      const x1 = readNumber()
      const y1 = readNumber()
      sampleLine(cx, cy, x1, y1)
      cx = x1
      cy = y1
      continue
    }
    if (cmd === 'C') {
      const x1 = readNumber()
      const y1 = readNumber()
      const x2 = readNumber()
      const y2 = readNumber()
      const x3 = readNumber()
      const y3 = readNumber()
      sampleCubic(cx, cy, x1, y1, x2, y2, x3, y3)
      cx = x3
      cy = y3
      continue
    }
    if (cmd === 'Q') {
      const x1 = readNumber()
      const y1 = readNumber()
      const x2 = readNumber()
      const y2 = readNumber()
      sampleQuad(cx, cy, x1, y1, x2, y2)
      cx = x2
      cy = y2
      continue
    }
    if (cmd === 'Z') {
      break
    }
    i += 1
  }
  return points
}

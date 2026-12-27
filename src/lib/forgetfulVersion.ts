const RELEASE_VERSION_RE = /^v?(\d+)\.(\d+)\.(\d+)$/

export type ParsedReleaseVersion = readonly [major: number, minor: number, patch: number]

/** Parses a strict `major.minor.patch` release label; rejects prerelease and junk. */
export function parseReleaseVersion(version: string): ParsedReleaseVersion | null {
  const trimmed = version.trim()
  if (!trimmed) return null
  const match = RELEASE_VERSION_RE.exec(trimmed)
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function compareRelease(left: ParsedReleaseVersion, right: ParsedReleaseVersion): number {
  const [lMajor, lMinor, lPatch] = left
  const [rMajor, rMinor, rPatch] = right
  if (lMajor !== rMajor) return lMajor - rMajor
  if (lMinor !== rMinor) return lMinor - rMinor
  if (lPatch !== rPatch) return lPatch - rPatch
  return 0
}

/** True when `version` is a parsed release strictly older than `minimum`. */
export function forgetfulVersionBefore(version: string, minimum: string): boolean {
  const left = parseReleaseVersion(version)
  const right = parseReleaseVersion(minimum)
  if (!left || !right) return false
  return compareRelease(left, right) < 0
}

/**
 * False when we should show the "older than v0.8.2" entity `q` filter notice.
 * Unknown, prerelease (`0.0.0-dev`), and bare `0.0.0` do not trigger a warning.
 */
export function entityListFilterSupported(version: string | null | undefined): boolean {
  if (version === null || version === undefined || version === '') return true
  const parsed = parseReleaseVersion(version)
  if (!parsed) return true
  if (parsed[0] === 0 && parsed[1] === 0 && parsed[2] === 0) return true
  return !forgetfulVersionBefore(version, '0.8.2')
}

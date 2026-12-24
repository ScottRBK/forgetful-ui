function versionParts(version: string): number[] {
  return version.split('.').map((part) => {
    const parsed = Number.parseInt(part, 10)
    return Number.isFinite(parsed) ? parsed : 0
  })
}

/** True when `version` is strictly older than `minimum` (semver triple). */
export function forgetfulVersionBefore(version: string, minimum: string): boolean {
  const left = versionParts(version)
  const right = versionParts(minimum)
  for (let index = 0; index < 3; index += 1) {
    const a = left[index] ?? 0
    const b = right[index] ?? 0
    if (a < b) return true
    if (a > b) return false
  }
  return false
}

export function entityListFilterSupported(version: string | null | undefined): boolean {
  if (version === null || version === undefined || version === '') return true
  return !forgetfulVersionBefore(version, '0.8.2')
}

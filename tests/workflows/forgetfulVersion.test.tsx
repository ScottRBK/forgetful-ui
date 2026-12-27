import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { EntityFilterVersionNotice } from '../../src/components/EntityFilterVersionNotice'
import {
  entityListFilterSupported,
  forgetfulVersionBefore,
  parseReleaseVersion,
} from '../../src/lib/forgetfulVersion'

describe('forgetfulVersion', () => {
  it('parses optional v prefix on release versions', () => {
    expect(parseReleaseVersion('v1.0.0')).toEqual([1, 0, 0])
    expect(forgetfulVersionBefore('v1.0.0', '0.8.2')).toBe(false)
  })

  it('rejects prerelease and unknown labels', () => {
    expect(parseReleaseVersion('0.0.0-dev')).toBeNull()
    expect(parseReleaseVersion('unknown')).toBeNull()
    expect(entityListFilterSupported('0.0.0-dev')).toBe(true)
    expect(entityListFilterSupported('unknown')).toBe(true)
  })

  it('flags only real releases strictly below 0.8.2 (not 0.0.0)', () => {
    expect(entityListFilterSupported('0.8.1')).toBe(false)
    expect(entityListFilterSupported('0.8.2')).toBe(true)
    expect(entityListFilterSupported('0.9.0')).toBe(true)
    expect(entityListFilterSupported('0.0.0')).toBe(true)
    expect(entityListFilterSupported('')).toBe(true)
  })

  it('renders the old-server notice only when asked', () => {
    const { rerender } = render(<EntityFilterVersionNotice show={false} />)
    expect(screen.queryByText(/older than v0\.8\.2/)).not.toBeInTheDocument()
    rerender(<EntityFilterVersionNotice show />)
    expect(screen.getByText(/older than v0\.8\.2/)).toBeInTheDocument()
  })
})

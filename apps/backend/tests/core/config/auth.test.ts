import { describe, expect, it } from 'bun:test'

import { normalisePrefix, resolveDevLoginGates } from '@/core/config/auth'

describe('normalisePrefix', () => {
  it('normalises a mount prefix to empty or one leading slash without a trailing slash', () => {
    expect(normalisePrefix('')).toBe('')
    expect(normalisePrefix('/')).toBe('')
    expect(normalisePrefix('/api')).toBe('/api')
    expect(normalisePrefix('api')).toBe('/api')
    expect(normalisePrefix('/api/')).toBe('/api')
    expect(normalisePrefix('  api/  ')).toBe('/api')
  })
})

describe('resolveDevLoginGates', () => {
  const on = { devLoginEnabled: true, devLoginAsEnabled: true }

  it('enables both switches for local dev', () => {
    expect(resolveDevLoginGates({ ...on, nodeEnv: undefined })).toEqual({
      devLoginEnabled: true,
      devLoginAsEnabled: true,
    })
    expect(resolveDevLoginGates({ ...on, nodeEnv: 'development' })).toEqual({
      devLoginEnabled: true,
      devLoginAsEnabled: true,
    })
  })

  it('forces both off under NODE_ENV=production, whatever the flags say', () => {
    expect(resolveDevLoginGates({ ...on, nodeEnv: 'production' })).toEqual({
      devLoginEnabled: false,
      devLoginAsEnabled: false,
    })
  })

  it('turns login-as off on its own flag without touching the Sigarra dev login', () => {
    expect(resolveDevLoginGates({ devLoginEnabled: true, devLoginAsEnabled: false, nodeEnv: undefined })).toEqual({
      devLoginEnabled: true,
      devLoginAsEnabled: false,
    })
  })

  it('turns login-as off when the dev login is off', () => {
    expect(resolveDevLoginGates({ devLoginEnabled: false, devLoginAsEnabled: true, nodeEnv: undefined })).toEqual({
      devLoginEnabled: false,
      devLoginAsEnabled: false,
    })
  })
})

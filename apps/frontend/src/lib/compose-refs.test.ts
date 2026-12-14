import { describe, expect, it, vi } from 'vitest'

import { composeRefs } from '@/lib/compose-refs'

describe('composeRefs', () => {
  it('writes the node into object refs and calls callback refs', () => {
    const objectRef = { current: null as HTMLDivElement | null }
    const callbackRef = vi.fn()
    const node = document.createElement('div')

    composeRefs<HTMLDivElement>(objectRef, callbackRef)(node)

    expect(objectRef.current).toBe(node)
    expect(callbackRef).toHaveBeenCalledWith(node)
  })

  it('ignores missing refs and forwards the detach (null) call', () => {
    const callbackRef = vi.fn()
    const objectRef = { current: document.createElement('div') as HTMLDivElement | null }

    composeRefs<HTMLDivElement>(undefined, null, objectRef, callbackRef)(null)

    expect(objectRef.current).toBeNull()
    expect(callbackRef).toHaveBeenCalledWith(null)
  })
})

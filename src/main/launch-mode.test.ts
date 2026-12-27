import { describe, expect, it } from 'vitest'
import { launchMode } from './launch-mode'

describe('launchMode', () => {
  it('shows the real app to the owner', () => {
    const expected = { isHidden: false, isDemo: false, isProbe: false, spareData: null }
    expect(launchMode({}, false)).toEqual(expected)
    expect(launchMode({}, true)).toEqual(expected)
  })

  it('shows the demo to the owner', () => {
    expect(launchMode({ TEKA_DEMO: '1' }, true)).toEqual({
      isHidden: false,
      isDemo: true,
      isProbe: false,
      spareData: 'teka-demo',
    })
  })

  it.each([
    ['nothing else', {}],
    ['the demo', { TEKA_DEMO: '1' }],
    ['a demo with a full disk', { TEKA_DEMO: 'no-space' }],
    ['the hidden mode', { TEKA_HIDDEN: '1' }],
  ])('hides what a session starts with %s, and keeps it off the real data', (_name, env) => {
    expect(launchMode({ ...env, CLAUDECODE: '1' }, true)).toEqual({
      isHidden: true,
      isDemo: true,
      isProbe: false,
      spareData: 'teka-hidden',
    })
  })

  it('does not need TEKA_DEMO to hide', () => {
    expect(launchMode({ TEKA_HIDDEN: '1' }, true)).toMatchObject({ isHidden: true, isDemo: true })
  })

  it('hides the built app too, with empty data', () => {
    expect(launchMode({ CLAUDECODE: '1', TEKA_DEMO: '1' }, false)).toEqual({
      isHidden: true,
      isDemo: false,
      isProbe: false,
      spareData: 'teka-hidden',
    })
  })

  it('keeps the real sign-in for the probe, but shows nothing', () => {
    const expected = { isHidden: true, isDemo: false, isProbe: true, spareData: null }
    expect(launchMode({ TEKA_PROBE: '1' }, true)).toEqual(expected)
    expect(launchMode({ TEKA_PROBE: '1', CLAUDECODE: '1' }, true)).toEqual(expected)
  })

  it('has no probe in the built app', () => {
    expect(launchMode({ TEKA_PROBE: '1' }, false)).toMatchObject({ isProbe: false })
  })
})

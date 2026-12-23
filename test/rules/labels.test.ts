import { test, expect } from 'vitest'
import { LABELS, toWire, label } from '../../supabase/functions/_shared/labels.js'
import { demoCore } from '../../supabase/functions/_shared/rules/demo-core.js'

test('every kind of help and every ordering the demo offers has a stored value', () => {
  const core = demoCore('2026-12-23', () => 'x')
  expect(core.helpTypes.map(h => toWire('help', h)).sort()).toEqual(['advice', 'collaboration', 'encouragement', 'feedback', 'funding', 'hands_on', 'introduction'])
  expect(core.modes.map(m => toWire('mode', m))).toEqual(['fit', 'close', 'recent', 'city', 'need'])
})
test('labels map both ways and an unknown label is an error', () => {
  expect(label('rating', 'irrelevant')).toBe('Not relevant'); expect(toWire('channel', 'WhatsApp')).toBe('whatsapp')
  expect(toWire('task', 'Promise')).toBe('promise'); expect(LABELS.state.blocked).toBe('Do not contact')
  expect(() => toWire('help', 'Charity')).toThrow()
})

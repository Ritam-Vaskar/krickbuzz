import assert from 'node:assert/strict'
import test from 'node:test'
import { buildMatchMomentum } from './match-momentum.js'

test('aggregates stored runs and wickets by over and innings', () => {
  const innings = buildMatchMomentum(
    [
      { inningsId: 'first', overNumber: 0, totalRuns: 4, isWicket: false },
      { inningsId: 'first', overNumber: 0, totalRuns: 1, isWicket: true },
      { inningsId: 'first', overNumber: 1, totalRuns: 2, isWicket: false },
      { inningsId: 'second', overNumber: 0, totalRuns: 6, isWicket: false },
    ],
    [
      { inningsId: 'first', inningsNumber: 1, label: '1st innings' },
      { inningsId: 'second', inningsNumber: 2, label: '2nd innings' },
    ],
  )

  assert.deepEqual(
    innings.map(({ label, overs }) => ({ label, overs })),
    [
      {
        label: '1st innings',
        overs: [
          { over: 1, runs: 5, wickets: 1, deliveries: 2 },
          { over: 2, runs: 2, wickets: 0, deliveries: 1 },
        ],
      },
      {
        label: '2nd innings',
        overs: [{ over: 1, runs: 6, wickets: 0, deliveries: 1 }],
      },
    ],
  )
})

test('ignores malformed deliveries and identifies simulated data', () => {
  const innings = buildMatchMomentum(
    [
      { inningsId: 'first', overNumber: -1, totalRuns: 5, isWicket: false },
      { inningsId: 'missing', overNumber: 0, totalRuns: 3, isWicket: false },
      { inningsId: 'first', overNumber: 0, totalRuns: null, isWicket: false },
      { inningsId: 'first', overNumber: 0, totalRuns: 2, isWicket: false },
    ],
    [{ inningsId: 'first', inningsNumber: 1 }],
    true,
  )

  assert.equal(innings[0].isSimulated, true)
  assert.deepEqual(innings[0].overs, [{ over: 1, runs: 2, wickets: 0, deliveries: 1 }])
})

import { isLegalDelivery } from './rules.js'

export const OUTCOME_KEYS = Object.freeze([
  'dot',
  'single',
  'two',
  'four',
  'six',
  'wide',
  'noBall',
  'wicket',
])

// Weights are relative (not required to sum to 100). Wides and no-balls are
// rare extras, boundaries ~19% of deliveries and wickets ~3% of legal balls.
export const DEFAULT_DISTRIBUTION = Object.freeze({
  dot: 35,
  single: 31,
  two: 9,
  four: 13,
  six: 6,
  wide: 2.5,
  noBall: 0.5,
  wicket: 3,
})

const OUTCOME_DELIVERIES = Object.freeze({
  dot: Object.freeze({ runsOffBat: 0, extras: 0, extraType: null, isWicket: false }),
  single: Object.freeze({ runsOffBat: 1, extras: 0, extraType: null, isWicket: false }),
  two: Object.freeze({ runsOffBat: 2, extras: 0, extraType: null, isWicket: false }),
  four: Object.freeze({ runsOffBat: 4, extras: 0, extraType: null, isWicket: false }),
  six: Object.freeze({ runsOffBat: 6, extras: 0, extraType: null, isWicket: false }),
  wide: Object.freeze({ runsOffBat: 0, extras: 1, extraType: 'WIDE', isWicket: false }),
  noBall: Object.freeze({ runsOffBat: 0, extras: 1, extraType: 'NO_BALL', isWicket: false }),
  wicket: Object.freeze({ runsOffBat: 0, extras: 0, extraType: null, isWicket: true }),
})

export function normalizeDistribution(overrides = {}) {
  if (overrides === null || overrides === undefined) {
    return DEFAULT_DISTRIBUTION
  }
  if (typeof overrides !== 'object' || Array.isArray(overrides)) {
    throw new TypeError('Simulator distribution must be an object of outcome weights.')
  }

  const merged = { ...DEFAULT_DISTRIBUTION }
  for (const [key, weight] of Object.entries(overrides)) {
    if (!OUTCOME_KEYS.includes(key)) {
      throw new TypeError(`Unknown simulator outcome "${key}". Allowed: ${OUTCOME_KEYS.join(', ')}.`)
    }
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) {
      throw new TypeError(`Simulator weight for "${key}" must be a non-negative number.`)
    }
    merged[key] = weight
  }

  const normalized = {}
  let total = 0
  for (const key of OUTCOME_KEYS) {
    const weight = merged[key]
    normalized[key] = weight
    total += weight
  }
  if (total <= 0) {
    throw new RangeError('Simulator distribution must have a positive total weight.')
  }
  return Object.freeze(normalized)
}

export function parseDistributionConfig(raw) {
  if (raw === null || raw === undefined) return DEFAULT_DISTRIBUTION
  if (typeof raw === 'object') return normalizeDistribution(raw)
  const text = String(raw).trim()
  if (text.length === 0) return DEFAULT_DISTRIBUTION

  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new TypeError('SIMULATOR_DISTRIBUTION must be valid JSON.')
  }
  return normalizeDistribution(parsed)
}

export function pickOutcome(distribution = DEFAULT_DISTRIBUTION, rng = Math.random) {
  const weights = distribution ?? DEFAULT_DISTRIBUTION
  let total = 0
  for (const key of OUTCOME_KEYS) total += weights[key] ?? 0
  if (!(total > 0)) throw new RangeError('Simulator distribution has no positive weights.')

  const sample = Math.min(Math.max(rng(), 0), 0.999999999) * total
  let cumulative = 0
  for (const key of OUTCOME_KEYS) {
    cumulative += weights[key] ?? 0
    if (sample < cumulative) return key
  }
  return OUTCOME_KEYS[OUTCOME_KEYS.length - 1]
}

export function outcomeToDelivery(outcome) {
  const template = OUTCOME_DELIVERIES[outcome]
  if (!template) throw new TypeError(`Unsupported simulator outcome "${outcome}".`)
  return {
    ...template,
    totalRuns: template.runsOffBat + template.extras,
    legalDelivery: isLegalDelivery(template.extraType),
  }
}

import { TIME_ZONE } from '@/lib/constants'

const dayFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: TIME_ZONE,
  weekday: 'short',
  day: '2-digit',
  month: 'short',
})

const timeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
})

const longDateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

const monthYearFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: TIME_ZONE,
  month: 'short',
  year: 'numeric',
})

const pointsFormatter = new Intl.NumberFormat('en-IN')

const clockFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
})

function partsToObject(formatter, value) {
  return Object.fromEntries(formatter.formatToParts(new Date(value)).map((part) => [part.type, part.value]))
}

export function formatMatchDay(value) {
  if (!value) return ''
  const parts = partsToObject(dayFormatter, value)
  return `${parts.weekday}, ${parts.day} ${parts.month}`
}

export function formatMatchTime(value) {
  if (!value) return ''
  const parts = partsToObject(timeFormatter, value)
  const period = (parts.dayPeriod || '').toLowerCase().replace(/\./g, '')
  return `${parts.hour}:${parts.minute} ${period}`
}

export function formatLongDate(value) {
  if (!value) return ''
  return longDateFormatter.format(new Date(value))
}

export function formatMonthYear(value) {
  if (!value) return ''
  return monthYearFormatter.format(new Date(value))
}

export function formatPoints(value) {
  if (!Number.isFinite(Number(value))) return '0'
  return pointsFormatter.format(Number(value))
}

export function formatOvers(overs) {
  const value = Number(overs)
  return Number.isFinite(value) ? value.toFixed(1) : '0.0'
}

export function formatDecimal(value, digits = 2) {
  const number = Number(value)
  return Number.isFinite(number) ? number.toFixed(digits) : (0).toFixed(digits)
}

export function padRank(value) {
  return String(value).padStart(2, '0')
}

export function formatClockTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const parts = Object.fromEntries(
    clockFormatter.formatToParts(date).map((part) => [part.type, part.value]),
  )
  const period = (parts.dayPeriod || '').toLowerCase().replace(/\./g, '')
  return `${parts.hour}:${parts.minute}:${parts.second} ${period}`
}

export function formatRelativeAge(seconds) {
  const value = Math.max(0, Math.round(Number(seconds) || 0))
  if (value < 5) return 'just now'
  if (value < 60) return `${value}s ago`
  const minutes = Math.floor(value / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

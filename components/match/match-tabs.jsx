'use client'

import { useRef } from 'react'
import { cn } from '@/lib/utils'

const PANEL_ID_BASE = 'match-centre-panel'
const TAB_ID_BASE = 'match-centre-tab'

export default function MatchTabs({
  tabs = [],
  value,
  onChange,
  ariaLabel = 'Match centre sections',
  children,
}) {
  const buttonRefs = useRef({})

  function focusTab(id) {
    const node = buttonRefs.current[id]
    if (node) node.focus()
  }

  function handleKeyDown(event, index) {
    let nextIndex = null

    if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = tabs.length - 1

    if (nextIndex == null) return

    event.preventDefault()
    const nextTab = tabs[nextIndex]
    onChange(nextTab.id)
    focusTab(nextTab.id)
  }

  return (
    <div className="mt-6">
      <div
        role="tablist"
        aria-label={ariaLabel}
        aria-orientation="horizontal"
        className="scrollbar-none flex w-full gap-1 overflow-x-auto rounded-full border border-border bg-surface p-1.5"
      >
        {tabs.map((tab, index) => {
          const selected = tab.id === value
          const Icon = tab.icon

          return (
            <button
              key={tab.id}
              ref={(node) => {
                buttonRefs.current[tab.id] = node
              }}
              type="button"
              role="tab"
              id={`${TAB_ID_BASE}-${tab.id}`}
              aria-selected={selected}
              aria-controls={selected ? `${PANEL_ID_BASE}-${tab.id}` : undefined}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(tab.id)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              className={cn(
                'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-primary/60',
                selected
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground',
              )}
            >
              {Icon ? <Icon size={14} aria-hidden="true" /> : null}
              {tab.label}
            </button>
          )
        })}
      </div>

      <div
        role="tabpanel"
        id={`${PANEL_ID_BASE}-${value}`}
        aria-labelledby={`${TAB_ID_BASE}-${value}`}
        tabIndex={0}
        className="mt-4 rounded-[1.75rem] outline-none focus-visible:ring-2 focus-visible:ring-primary/45"
      >
        {children}
      </div>
    </div>
  )
}

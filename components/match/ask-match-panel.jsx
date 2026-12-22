'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Loader2, Send, Sparkles, X } from 'lucide-react'
import { getTeamById } from '@/lib/cricket'
import { cn } from '@/lib/utils'
import ReadAnswerAloudButton from './read-answer-aloud-button'
import VoiceQuestionInput from './voice-question-input'

const MAX_QUESTION_LENGTH = 300
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'

function buildSuggestions(match) {
  if (!match) return []
  if (match.status === 'live' && match.live) {
    const battingTeam = getTeamById(match, match.live.battingTeamId)
    const items = []
    if (match.live.chase) items.push(`What do ${battingTeam?.shortName || 'they'} need from here?`)
    items.push('Who has the momentum?', 'How is the bowler going?', 'Who is the favourite now?')
    return items
  }
  if (match.status === 'completed') {
    return ['Who won?', 'What was the momentum like?', 'Where was it played?']
  }
  return ['When does it start?', 'Who are the favourites?', 'Where is it being played?']
}

export default function AskMatchPanel({ match, onAsk }) {
  const [open, setOpen] = useState(false)
  const [thread, setThread] = useState([])
  const [draft, setDraft] = useState('')
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState(null)
  const [failedQuestion, setFailedQuestion] = useState(null)
  const [voiceSupported, setVoiceSupported] = useState(true)
  const [voiceStatus, setVoiceStatus] = useState('')

  const triggerRef = useRef(null)
  const dialogRef = useRef(null)
  const inputRef = useRef(null)
  const threadRef = useRef(null)
  const counterRef = useRef(0)
  const askingRef = useRef(false)

  const suggestions = buildSuggestions(match)

  const closePanel = useCallback(() => {
    setOpen(false)
    window.requestAnimationFrame(() => {
      if (triggerRef.current) triggerRef.current.focus()
    })
  }, [])

  const openPanel = useCallback(() => {
    setOpen(true)
  }, [])

  useEffect(() => {
    if (!open) return undefined

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closePanel()
        return
      }
      if (event.key !== 'Tab') return
      const dialog = dialogRef.current
      if (!dialog) return
      const focusable = [...dialog.querySelectorAll(FOCUSABLE_SELECTOR)]
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    const focusTimer = window.setTimeout(() => {
      if (inputRef.current) inputRef.current.focus()
    }, 0)

    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleKeyDown)
      window.clearTimeout(focusTimer)
    }
  }, [open, closePanel])

  useEffect(() => {
    const node = threadRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [thread, asking])

  const runAsk = useCallback(
    async (question) => {
      if (!question || askingRef.current) return
      askingRef.current = true
      setAsking(true)
      setError(null)
      setFailedQuestion(null)
      try {
        const result = await onAsk(question)
        counterRef.current += 1
        setThread((previous) => [
          ...previous,
          {
            id: `a-${Date.now()}-${counterRef.current}`,
            role: 'assistant',
            text: result?.answer || 'No answer came back for that one.',
            followUps: Array.isArray(result?.followUps) ? result.followUps : [],
          },
        ])
      } catch (askError) {
        setError(askError?.message || 'The match assistant could not answer. Please try again.')
        setFailedQuestion(question)
      } finally {
        askingRef.current = false
        setAsking(false)
      }
    },
    [onAsk],
  )

  const ask = useCallback(
    (rawQuestion) => {
      const question = String(rawQuestion || '').trim().slice(0, MAX_QUESTION_LENGTH)
      if (!question || askingRef.current) return
      counterRef.current += 1
      setThread((previous) => [
        ...previous,
        { id: `q-${Date.now()}-${counterRef.current}`, role: 'user', text: question },
      ])
      setDraft('')
      runAsk(question)
    },
    [runAsk],
  )

  function handleSubmit(event) {
    event.preventDefault()
    ask(draft)
  }

  function handleInputKeyDown(event) {
    if (event.key !== 'Enter') return
    if (event.nativeEvent?.isComposing || event.keyCode === 229) {
      event.preventDefault()
    }
  }

  const lastAssistantId = [...thread].reverse().find((item) => item.role === 'assistant')?.id
  const hasThread = thread.length > 0

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={openPanel}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="fixed bottom-24 right-4 z-40 inline-flex h-12 items-center gap-2 rounded-full bg-primary pl-4 pr-5 text-sm font-semibold text-primary-foreground shadow-[0_18px_45px_-15px_rgba(0,0,0,0.9)] outline-none transition-[transform,background-color] duration-200 hover:-translate-y-0.5 hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background md:bottom-8 md:right-8"
      >
        <Sparkles size={16} aria-hidden="true" />
        Ask the match
      </button>

      {open && typeof document !== 'undefined'
        ? createPortal(
            <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-6">
              <div
                aria-hidden="true"
                onClick={closePanel}
                className="absolute inset-0 bg-background/80 backdrop-blur-sm"
              />

              <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="ask-match-heading"
                className="relative flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-[1.9rem] border border-border-strong bg-surface shadow-[0_35px_100px_-30px_rgba(0,0,0,0.95)] sm:max-w-lg sm:rounded-[1.9rem]"
              >
                <header className="flex items-start justify-between gap-4 border-b border-border/70 px-5 py-4 sm:px-6">
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
                      <Sparkles size={17} aria-hidden="true" />
                    </span>
                    <div>
                      <h2
                        id="ask-match-heading"
                        className="text-base font-semibold tracking-[-0.03em] text-foreground"
                      >
                        Ask the match
                      </h2>
                      <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                        Answers are grounded in the snapshot on this page.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={closePanel}
                    aria-label="Close Ask the match"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border-strong bg-background/40 text-muted-foreground outline-none transition-colors hover:border-primary/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/60"
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </header>

                <div
                  ref={threadRef}
                  className="scrollbar-none flex-1 overflow-y-auto px-5 py-4 sm:px-6"
                >
                  {!hasThread ? (
                    <div className="flex flex-col items-center py-4 text-center">
                      <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-primary">
                        <Sparkles size={20} aria-hidden="true" />
                      </span>
                      <p className="mt-4 text-sm font-semibold text-foreground">
                        Ask anything about this match
                      </p>
                      <p className="mt-1.5 max-w-sm text-pretty text-xs leading-5 text-muted-foreground">
                        Chase maths, momentum, who is bowling well — pick a suggestion or type your
                        own question below.
                      </p>

                      <div className="mt-4 flex flex-wrap justify-center gap-2">
                        {suggestions.map((suggestion) => (
                          <button
                            key={suggestion}
                            type="button"
                            onClick={() => ask(suggestion)}
                            disabled={asking}
                            className="rounded-full border border-border-strong bg-background/40 px-3 py-1.5 text-xs text-foreground outline-none transition-colors hover:border-primary/40 hover:bg-primary/[0.06] focus-visible:ring-2 focus-visible:ring-primary/60 disabled:opacity-60"
                          >
                            {suggestion}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <ol className="flex flex-col gap-3.5" aria-live="polite">
                      {thread.map((item) =>
                        item.role === 'user' ? (
                          <li key={item.id} className="flex justify-end">
                            <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-sm leading-5 text-primary-foreground">
                              {item.text}
                            </p>
                          </li>
                        ) : (
                          <li key={item.id} className="flex items-start gap-2.5">
                            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-primary/25 bg-primary/10 text-primary">
                              <Sparkles size={13} aria-hidden="true" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="whitespace-pre-wrap text-pretty break-words rounded-2xl rounded-tl-md border border-border bg-background/50 px-3.5 py-2.5 text-sm leading-6 text-foreground/90">
                                {item.text}
                              </p>
                              {item.id === lastAssistantId ? (
                                <ReadAnswerAloudButton text={item.text} />
                              ) : null}
                              {item.followUps?.length && item.id === lastAssistantId ? (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {item.followUps.map((followUp) => (
                                    <button
                                      key={followUp}
                                      type="button"
                                      onClick={() => ask(followUp)}
                                      disabled={asking}
                                      className={cn(
                                        'rounded-full border border-border-strong px-2.5 py-1 text-[11px] text-muted-foreground outline-none transition-colors hover:border-primary/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/60 disabled:opacity-60',
                                      )}
                                    >
                                      {followUp}
                                    </button>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          </li>
                        ),
                      )}

                      {asking ? (
                        <li className="flex items-center gap-2.5" role="status">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-primary/25 bg-primary/10 text-primary">
                            <Sparkles size={13} aria-hidden="true" />
                          </span>
                          <span className="inline-flex items-center gap-2 rounded-2xl rounded-tl-md border border-border bg-background/50 px-3.5 py-2.5 text-xs text-muted-foreground">
                            <Loader2
                              size={13}
                              aria-hidden="true"
                              className="motion-safe:animate-spin"
                            />
                            Reading the match…
                          </span>
                        </li>
                      ) : null}
                    </ol>
                  )}
                </div>

                <div className="border-t border-border/70 px-5 py-4 sm:px-6">
                  {error ? (
                    <div
                      role="alert"
                      className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-wicket/30 bg-wicket/[0.07] px-3.5 py-2.5"
                    >
                      <p className="text-xs leading-5 text-foreground">{error}</p>
                      {failedQuestion ? (
                        <button
                          type="button"
                          onClick={() => runAsk(failedQuestion)}
                          className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-primary/60"
                        >
                          Try again
                        </button>
                      ) : null}
                    </div>
                  ) : null}

                  <form onSubmit={handleSubmit}>
                    <label htmlFor="ask-match-input" className="sr-only">
                      Ask a question about this match
                    </label>
                    <div className="flex items-center gap-2">
                      <VoiceQuestionInput
                        value={draft}
                        onChange={setDraft}
                        onStatusChange={setVoiceStatus}
                        onSupportChange={setVoiceSupported}
                        disabled={asking}
                      />
                      <input
                        ref={inputRef}
                        id="ask-match-input"
                        type="text"
                        value={draft}
                        onChange={(event) =>
                          setDraft(event.target.value.slice(0, MAX_QUESTION_LENGTH))
                        }
                        onKeyDown={handleInputKeyDown}
                        maxLength={MAX_QUESTION_LENGTH}
                        autoComplete="off"
                        placeholder="e.g. What do they need from here?"
                        className="h-11 w-full rounded-full border border-border-strong bg-background/50 px-4 text-sm text-foreground outline-none transition-colors placeholder:text-subtle-foreground focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-primary/40"
                      />
                      <button
                        type="submit"
                        disabled={asking || !draft.trim()}
                        aria-label="Send question"
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground outline-none transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:opacity-40"
                      >
                        {asking ? (
                          <Loader2
                            size={16}
                            aria-hidden="true"
                            className="motion-safe:animate-spin"
                          />
                        ) : (
                          <Send size={16} aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    {!voiceSupported ? (
                      <p className="mt-2 text-[11px] leading-4 text-muted-foreground" role="status">
                        Voice input is not supported in this browser. You can type your question.
                      </p>
                    ) : null}
                    {voiceStatus ? (
                      <p className="mt-2 text-[11px] leading-4 text-muted-foreground" role="status">
                        {voiceStatus}
                      </p>
                    ) : null}
                  </form>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  )
}

'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Loader2, MessageSquare, Send } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-provider'
import { buttonStyles } from '@/components/ui/button'
import InitialsAvatar from '@/components/ui/initials-avatar'
import { buildAuthHref } from '@/lib/auth-redirect'
import { formatClockTime } from '@/lib/format'
import { cn } from '@/lib/utils'

const MAX_LENGTH = 240

function shortTime(value) {
  return formatClockTime(value).replace(/:\d\d(?=\s)/, '')
}

function ChatMessage({ message }) {
  const mine = Boolean(message.mine)

  return (
    <article className={cn('flex items-start gap-3', mine && 'flex-row-reverse')}>
      <InitialsAvatar initials={message.initials || '??'} tone={message.tone || 'ice'} size="sm" />
      <div
        className={cn(
          'min-w-0 max-w-[85%] rounded-2xl border px-3.5 py-2.5',
          mine ? 'border-primary/30 bg-primary/[0.08]' : 'border-border bg-background/45',
        )}
      >
        <div className={cn('flex flex-wrap items-baseline gap-x-2 gap-y-0.5', mine && 'justify-end')}>
          <p className="text-xs font-semibold text-foreground">
            {message.author}
            {mine ? <span className="sr-only"> (you)</span> : null}
          </p>
          <time
            dateTime={message.at}
            className="font-mono text-[10px] leading-none text-subtle-foreground"
          >
            {shortTime(message.at)}
          </time>
        </div>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-5 text-foreground/90">
          {message.text}
        </p>
      </div>
    </article>
  )
}

export default function FanChatPanel({
  matchId,
  messages = [],
  onSend,
  matchStatus = 'live',
  connection = 'live',
}) {
  const { isAuthenticated, status: authStatus } = useAuth()
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState(null)
  const [failedText, setFailedText] = useState(null)
  const listRef = useRef(null)
  const messageCount = messages.length

  const closed = matchStatus === 'completed'
  const offline = connection === 'offline'
  const remaining = MAX_LENGTH - draft.length
  const canSend = !closed && !sending && !offline && draft.trim().length > 0

  useEffect(() => {
    const node = listRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [messageCount])

  async function send(rawText) {
    const text = String(rawText || '').trim()
    if (!text || sending || closed || offline) return
    setSending(true)
    setError(null)
    setFailedText(null)
    try {
      await onSend(text)
      setDraft('')
    } catch (sendError) {
      setError(sendError?.message || 'Message not sent. Check your connection and try again.')
      setFailedText(text)
    } finally {
      setSending(false)
    }
  }

  function handleKeyDown(event) {
    if (event.key !== 'Enter' || event.shiftKey) return
    if (event.nativeEvent?.isComposing || event.keyCode === 229) return
    event.preventDefault()
    if (canSend) send(draft)
  }

  return (
    <section
      aria-labelledby="fan-chat-heading"
      className="overflow-hidden rounded-[1.75rem] border border-border bg-surface"
    >
      <header className="flex flex-wrap items-end justify-between gap-3 px-5 py-4 sm:px-6">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Fan chat
          </p>
          <h2 id="fan-chat-heading" className="mt-1 text-lg font-semibold tracking-[-0.03em] text-foreground">
            The stands, talking
          </h2>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-subtle-foreground">
          {messageCount} {messageCount === 1 ? 'message' : 'messages'}
        </span>
      </header>

      <div
        ref={listRef}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Fan chat messages"
        className="scrollbar-none flex max-h-[24rem] min-h-[12rem] flex-col gap-3.5 overflow-y-auto border-t border-border/70 px-5 py-4 sm:px-6"
      >
        {messageCount === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-primary">
              <MessageSquare size={18} aria-hidden="true" />
            </span>
            <p className="text-sm font-medium text-foreground">
              {closed ? 'The chat is closed for this match' : 'No chatter yet'}
            </p>
            <p className="max-w-xs text-pretty text-xs leading-5 text-muted-foreground">
              {closed
                ? 'Fan chat wraps when the final ball is bowled.'
                : 'Be the first voice in the stands — ask a question or call the finish.'}
            </p>
          </div>
        ) : (
          messages.map((message) => <ChatMessage key={message.id} message={message} />)
        )}
      </div>

      <div className="border-t border-border/70 px-5 py-4 sm:px-6">
        {closed ? (
          <p className="rounded-2xl border border-border bg-background/40 px-4 py-3 text-center text-xs leading-5 text-muted-foreground">
            Fan chat is read-only after the match. The commentary, predictions and leaderboard are
            still open to explore.
          </p>
        ) : !isAuthenticated && authStatus !== 'loading' ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-background/40 px-4 py-3">
            <p className="text-xs leading-5 text-muted-foreground">
              Sign in to join the live fan chat. You&apos;ll return right here after signing in.
            </p>
            <div className="flex items-center gap-2">
              <Link
                href={buildAuthHref('/login', matchId ? `/match/${encodeURIComponent(matchId)}?tab=chat` : '/')}
                className={buttonStyles({ size: 'sm' })}
              >
                Sign in
              </Link>
              <Link
                href={buildAuthHref('/signup', matchId ? `/match/${encodeURIComponent(matchId)}?tab=chat` : '/')}
                className={buttonStyles({ variant: 'secondary', size: 'sm' })}
              >
                Create account
              </Link>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (canSend) send(draft)
            }}
          >
            <label htmlFor="fan-chat-input" className="sr-only">
              Message the fan chat
            </label>
            <div className="flex items-end gap-2">
              <textarea
                id="fan-chat-input"
                value={draft}
                onChange={(event) => setDraft(event.target.value.slice(0, MAX_LENGTH))}
                onKeyDown={handleKeyDown}
                rows={1}
                maxLength={MAX_LENGTH}
                disabled={offline || sending}
                placeholder={offline ? "You're offline — reconnect to join the chat" : 'Say something to the stands…'}
                className="min-h-11 w-full resize-none rounded-2xl border border-border-strong bg-background/50 px-4 py-3 text-sm leading-5 text-foreground outline-none transition-colors placeholder:text-subtle-foreground focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={!canSend}
                aria-label="Send message"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground outline-none transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:opacity-40"
              >
                {sending ? (
                  <Loader2 size={16} aria-hidden="true" className="motion-safe:animate-spin" />
                ) : (
                  <Send size={16} aria-hidden="true" />
                )}
              </button>
            </div>

            <div className="mt-2 flex items-center justify-between gap-3 text-[11px] text-subtle-foreground">
              <span>
                {offline
                  ? "You're offline. Messages send once you're back online."
                  : 'Enter sends · Shift+Enter adds a line'}
              </span>
              <span className="font-mono" aria-label={`${remaining} characters remaining`}>
                {remaining}
              </span>
            </div>

            {error ? (
              <div
                role="alert"
                className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-wicket/30 bg-wicket/[0.07] px-3.5 py-2.5"
              >
                <p className="text-xs leading-5 text-foreground">{error}</p>
                {failedText ? (
                  <button
                    type="button"
                    onClick={() => send(failedText)}
                    className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-primary/60"
                  >
                    Retry
                  </button>
                ) : null}
              </div>
            ) : null}
          </form>
        )}
      </div>
    </section>
  )
}

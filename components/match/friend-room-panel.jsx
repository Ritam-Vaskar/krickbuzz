'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Copy, KeyRound, Link2, Loader2, Lock, Plus, Send, ShieldCheck, Users } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-provider'
import { buttonStyles } from '@/components/ui/button'
import InitialsAvatar from '@/components/ui/initials-avatar'
import { buildAuthHref, getCurrentRelativeUrl } from '@/lib/auth-redirect'
import {
  decryptRoomMessage,
  encryptRoomMessage,
  generateRoomKey,
  loadRoomKey,
  parseInviteInput,
  saveRoomKey,
} from '@/lib/friend-crypto'
import { formatClockTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import {
  createFriendRoom,
  joinFriendRoom,
  listFriendRoomMessages,
  listFriendRooms,
  postFriendRoomMessage,
} from '@/services/friend-rooms'

function shortTime(value) {
  return formatClockTime(value).replace(/:\d\d(?=\s)/, '')
}

function buildInviteLink(matchId, code, key) {
  if (typeof window === 'undefined') return ''
  const url = new URL(`/match/${encodeURIComponent(matchId)}`, window.location.origin)
  url.searchParams.set('room', code)
  url.hash = key ? `key=${encodeURIComponent(key)}` : ''
  return url.toString()
}

export default function FriendRoomPanel({
  matchId,
  incomingMessage = null,
  inviteCodeFromUrl = '',
  inviteKeyFromUrl = '',
  connection = 'live',
}) {
  const router = useRouter()
  const { isAuthenticated, status: authStatus, user } = useAuth()
  const [rooms, setRooms] = useState([])
  const [activeRoomId, setActiveRoomId] = useState(null)
  const [roomKeys, setRoomKeys] = useState({})
  const [messages, setMessages] = useState([])
  const [loadingRooms, setLoadingRooms] = useState(false)
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [mode, setMode] = useState('chat') // 'chat' | 'create' | 'join'
  const [roomName, setRoomName] = useState('')
  const [joinInput, setJoinInput] = useState(inviteCodeFromUrl || '')
  const [joinKeyInput, setJoinKeyInput] = useState(inviteKeyFromUrl || '')
  const [unlockKeyInput, setUnlockKeyInput] = useState('')
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState(null)
  const [copiedId, setCopiedId] = useState(null)
  const listRef = useRef(null)
  const handledUrlInviteRef = useRef(false)
  const redirectedInviteRef = useRef(false)

  useEffect(() => {
    if (!inviteCodeFromUrl || redirectedInviteRef.current) return
    if (authStatus === 'unauthenticated') {
      redirectedInviteRef.current = true
      const nextUrl = getCurrentRelativeUrl({ tab: 'friends' })
      router.replace(buildAuthHref('/login', nextUrl))
    }
  }, [authStatus, inviteCodeFromUrl, router])

  const activeRoom = rooms.find((room) => room.id === activeRoomId) ?? null
  const activeKey = activeRoom ? roomKeys[activeRoom.id] ?? loadRoomKey(activeRoom.id) : null
  const offline = connection === 'offline'

  const copyText = useCallback(async (id, value) => {
    if (!value || typeof navigator === 'undefined' || !navigator.clipboard) return
    try {
      await navigator.clipboard.writeText(value)
      setCopiedId(id)
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000)
    } catch {
      // Ignore clipboard permission errors.
    }
  }, [])

  const decryptList = useCallback(async (rawMessages, key) => {
    if (!key) {
      return rawMessages.map((msg) => ({ ...msg, plaintext: null, locked: true }))
    }
    return Promise.all(
      rawMessages.map(async (msg) => {
        const plaintext = await decryptRoomMessage(key, msg)
        return {
          ...msg,
          plaintext,
          locked: plaintext === null,
          mine: Boolean(msg.mine || (user?.id && msg.authorId === user.id)),
        }
      }),
    )
  }, [user?.id])

  // Load user's friend rooms for this match (and auto-join if URL has ?room=...#key=...)
  useEffect(() => {
    if (!isAuthenticated) return
    let cancelled = false

    async function load() {
      setLoadingRooms(true)
      setError(null)
      try {
        let joinedRoom = null
        if (inviteCodeFromUrl && !handledUrlInviteRef.current) {
          handledUrlInviteRef.current = true
          try {
            joinedRoom = await joinFriendRoom({ code: inviteCodeFromUrl })
            if (joinedRoom?.id && inviteKeyFromUrl) {
              saveRoomKey(joinedRoom.id, inviteKeyFromUrl)
              setRoomKeys((prev) => ({ ...prev, [joinedRoom.id]: inviteKeyFromUrl }))
            }
          } catch (joinErr) {
            if (!cancelled) setError(joinErr?.message || 'Could not join invited room.')
          }
        }

        const list = await listFriendRooms(matchId)
        if (cancelled) return
        setRooms(list)

        const keysMap = {}
        for (const room of list) {
          const saved = loadRoomKey(room.id)
          if (saved) keysMap[room.id] = saved
        }
        if (joinedRoom?.id && inviteKeyFromUrl) {
          keysMap[joinedRoom.id] = inviteKeyFromUrl
        }
        setRoomKeys((prev) => ({ ...keysMap, ...prev }))

        const targetId = joinedRoom?.id ?? list[0]?.id ?? null
        setActiveRoomId(targetId)
        if (!targetId && list.length === 0) setMode('create')
      } catch (err) {
        if (!cancelled) setError(err?.message || 'Unable to load friend rooms.')
      } finally {
        if (!cancelled) setLoadingRooms(false)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [isAuthenticated, matchId, inviteCodeFromUrl, inviteKeyFromUrl])

  // Load & decrypt messages when active room or key changes
  useEffect(() => {
    if (!isAuthenticated || !activeRoomId) {
      setMessages([])
      return
    }
    let cancelled = false

    async function loadMsgs() {
      setLoadingMessages(true)
      try {
        const { messages: raw } = await listFriendRoomMessages(activeRoomId)
        if (cancelled) return
        const decrypted = await decryptList(raw, activeKey)
        if (!cancelled) setMessages(decrypted)
      } catch (err) {
        if (!cancelled) setError(err?.message || 'Unable to load encrypted messages.')
      } finally {
        if (!cancelled) setLoadingMessages(false)
      }
    }

    void loadMsgs()
    return () => {
      cancelled = true
    }
  }, [isAuthenticated, activeRoomId, activeKey, decryptList])

  // Handle real-time incoming encrypted WebSocket message for the active room
  useEffect(() => {
    if (!incomingMessage || incomingMessage.roomId !== activeRoomId) return
    let cancelled = false

    async function appendLive() {
      const plaintext = activeKey ? await decryptRoomMessage(activeKey, incomingMessage) : null
      if (cancelled) return
      setMessages((prev) => {
        if (prev.some((item) => item.id === incomingMessage.id)) return prev
        return [
          ...prev,
          {
            ...incomingMessage,
            plaintext,
            locked: plaintext === null,
            mine: Boolean(user?.id && incomingMessage.authorId === user.id),
          },
        ]
      })
    }

    void appendLive()
    return () => {
      cancelled = true
    }
  }, [incomingMessage, activeRoomId, activeKey, user?.id])

  useEffect(() => {
    const node = listRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [messages.length])

  async function handleCreateRoom(event) {
    event.preventDefault()
    const trimmed = roomName.trim()
    if (!trimmed || busy) return
    setBusy(true)
    setError(null)
    try {
      const key = generateRoomKey()
      const created = await createFriendRoom({ matchId, name: trimmed })
      saveRoomKey(created.id, key)
      setRoomKeys((prev) => ({ ...prev, [created.id]: key }))
      setRooms((prev) => [created, ...prev])
      setActiveRoomId(created.id)
      setRoomName('')
      setMode('chat')
    } catch (err) {
      setError(err?.message || 'Could not create friend room.')
    } finally {
      setBusy(false)
    }
  }

  async function handleJoinRoom(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const parsed = parseInviteInput(joinInput)
      const code = parsed.code
      const key = (parsed.key || joinKeyInput).trim()
      if (!code) {
        setError('Enter an invite link or room code.')
        setBusy(false)
        return
      }
      const joined = await joinFriendRoom({ code })
      if (key) {
        saveRoomKey(joined.id, key)
        setRoomKeys((prev) => ({ ...prev, [joined.id]: key }))
      }
      setRooms((prev) =>
        prev.some((r) => r.id === joined.id)
          ? prev.map((r) => (r.id === joined.id ? joined : r))
          : [joined, ...prev],
      )
      setActiveRoomId(joined.id)
      setJoinInput('')
      setJoinKeyInput('')
      setMode('chat')
    } catch (err) {
      setError(err?.message || 'Could not join room. Check the invite code and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function handleSend(event) {
    event.preventDefault()
    const text = draft.trim()
    if (!text || !activeRoom || !activeKey || sending || offline) return
    setSending(true)
    setError(null)
    try {
      const encrypted = await encryptRoomMessage(activeKey, text)
      const saved = await postFriendRoomMessage(activeRoom.id, encrypted)
      setDraft('')
      setMessages((prev) => {
        if (prev.some((item) => item.id === saved.id)) return prev
        return [...prev, { ...saved, plaintext: text, locked: false, mine: true }]
      })
    } catch (err) {
      setError(err?.message || 'Encrypted message could not be sent.')
    } finally {
      setSending(false)
    }
  }

  function handleUnlockKey(event) {
    event.preventDefault()
    if (!activeRoom) return
    const parsed = parseInviteInput(unlockKeyInput)
    const candidateKey = (parsed.key || unlockKeyInput).trim()
    if (!candidateKey) return
    saveRoomKey(activeRoom.id, candidateKey)
    setRoomKeys((prev) => ({ ...prev, [activeRoom.id]: candidateKey }))
    setUnlockKeyInput('')
  }

  if (authStatus === 'loading' || (inviteCodeFromUrl && authStatus === 'unauthenticated')) {
    return (
      <section className="rounded-[1.75rem] border border-border bg-surface p-6 text-center sm:p-8">
        <Loader2 size={20} className="mx-auto animate-spin text-primary" aria-hidden="true" />
        <p className="mt-3 text-xs text-muted-foreground">
          {inviteCodeFromUrl && authStatus === 'unauthenticated'
            ? 'Redirecting to sign in so you can join this private room…'
            : 'Checking your session…'}
        </p>
      </section>
    )
  }

  if (!isAuthenticated) {
    const returnToFriends = `/match/${encodeURIComponent(matchId)}?tab=friends`
    return (
      <section className="rounded-[1.75rem] border border-border bg-surface p-6 text-center sm:p-8">
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-primary">
          <Lock size={18} aria-hidden="true" />
        </span>
        <h2 className="mt-3 text-lg font-semibold text-foreground">Private Encrypted Friend Rooms</h2>
        <p className="mx-auto mt-1.5 max-w-md text-xs leading-5 text-muted-foreground">
          Sign in to create a private encrypted watch-party room or join your friend&apos;s room. You&apos;ll be brought right back here after signing in.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <Link href={buildAuthHref('/login', returnToFriends)} className={buttonStyles({ size: 'sm' })}>
            Sign in to create or join
          </Link>
          <Link
            href={buildAuthHref('/signup', returnToFriends)}
            className={buttonStyles({ variant: 'secondary', size: 'sm' })}
          >
            Create account
          </Link>
        </div>
      </section>
    )
  }

  const inviteLink = activeRoom ? buildInviteLink(matchId, activeRoom.code, activeKey) : ''

  return (
    <section
      aria-labelledby="friend-room-heading"
      className="overflow-hidden rounded-[1.75rem] border border-border bg-surface"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
        <div>
          <p className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">
            <ShieldCheck size={13} aria-hidden="true" />
            End-to-end encrypted
          </p>
          <h2 id="friend-room-heading" className="mt-1 text-lg font-semibold tracking-[-0.03em] text-foreground">
            Private friend watch room
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => { setMode('create'); setError(null) }}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
              mode === 'create'
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background/50 text-foreground hover:border-border-strong',
            )}
          >
            <Plus size={13} aria-hidden="true" />
            Create room
          </button>
          <button
            type="button"
            onClick={() => { setMode('join'); setError(null) }}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
              mode === 'join'
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background/50 text-foreground hover:border-border-strong',
            )}
          >
            <Link2 size={13} aria-hidden="true" />
            Join with code
          </button>
        </div>
      </header>

      {rooms.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border/70 bg-background/30 px-5 py-2.5 sm:px-6">
          {rooms.map((room) => (
            <button
              key={room.id}
              type="button"
              onClick={() => { setActiveRoomId(room.id); setMode('chat'); setError(null) }}
              className={cn(
                'inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                room.id === activeRoomId && mode === 'chat'
                  ? 'border-primary/40 bg-primary/15 text-primary'
                  : 'border-border bg-surface text-muted-foreground hover:text-foreground',
              )}
            >
              <Lock size={11} aria-hidden="true" />
              <span>{room.name}</span>
              <span className="inline-flex items-center gap-1 font-mono text-[10px] opacity-80">
                <Users size={10} aria-hidden="true" />
                {room.memberCount}
              </span>
            </button>
          ))}
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="border-t border-wicket/30 bg-wicket/[0.08] px-5 py-2.5 text-xs text-foreground sm:px-6">
          {error}
        </div>
      ) : null}

      {mode === 'create' ? (
        <form onSubmit={handleCreateRoom} className="space-y-4 border-t border-border/70 p-5 sm:p-6">
          <div>
            <label htmlFor="friend-room-name" className="block text-xs font-medium text-foreground">
              Room name
            </label>
            <input
              id="friend-room-name"
              type="text"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              maxLength={80}
              placeholder="e.g. Hostel Watch Party"
              className="mt-1.5 h-10 w-full rounded-xl border border-border-strong bg-background/60 px-3.5 text-sm text-foreground outline-none focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary/50"
            />
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              A 256-bit AES-GCM encryption key is generated in your browser. Only friends with the invite link or secret key can read messages.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button type="submit" disabled={busy || roomName.trim().length < 2} className={buttonStyles({ size: 'sm' })}>
              {busy ? 'Creating…' : 'Create encrypted room'}
            </button>
            {rooms.length > 0 ? (
              <button type="button" onClick={() => setMode('chat')} className="text-xs text-muted-foreground hover:text-foreground">
                Cancel
              </button>
            ) : null}
          </div>
        </form>
      ) : null}

      {mode === 'join' ? (
        <form onSubmit={handleJoinRoom} className="space-y-4 border-t border-border/70 p-5 sm:p-6">
          <div>
            <label htmlFor="friend-room-join" className="block text-xs font-medium text-foreground">
              Invite link or room code
            </label>
            <input
              id="friend-room-join"
              type="text"
              value={joinInput}
              onChange={(e) => setJoinInput(e.target.value)}
              placeholder="Paste full invite link or code (e.g. KB-7F3A9C)"
              className="mt-1.5 h-10 w-full rounded-xl border border-border-strong bg-background/60 px-3.5 text-sm text-foreground outline-none focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary/50"
            />
          </div>
          <div>
            <label htmlFor="friend-room-key" className="block text-xs font-medium text-foreground">
              Secret key <span className="text-muted-foreground">(required if joining with code only)</span>
            </label>
            <input
              id="friend-room-key"
              type="text"
              value={joinKeyInput}
              onChange={(e) => setJoinKeyInput(e.target.value)}
              placeholder="Paste the room secret key"
              className="mt-1.5 h-10 w-full rounded-xl border border-border-strong bg-background/60 px-3.5 font-mono text-xs text-foreground outline-none focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary/50"
            />
          </div>
          <div className="flex items-center gap-3">
            <button type="submit" disabled={busy || !joinInput.trim()} className={buttonStyles({ size: 'sm' })}>
              {busy ? 'Joining…' : 'Join room'}
            </button>
            {rooms.length > 0 ? (
              <button type="button" onClick={() => setMode('chat')} className="text-xs text-muted-foreground hover:text-foreground">
                Cancel
              </button>
            ) : null}
          </div>
        </form>
      ) : null}

      {mode === 'chat' && activeRoom ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 bg-background/40 px-5 py-3 sm:px-6">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono text-[11px] font-semibold text-foreground">
                Code: {activeRoom.code}
              </span>
              {activeRoom.members?.length ? (
                <span className="text-[11px] text-muted-foreground">
                  · {activeRoom.members.length} {activeRoom.members.length === 1 ? 'member' : 'members'} (
                  {activeRoom.members.map((m) => m.name).join(', ')})
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => copyText('code', activeRoom.code)}
                className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
              >
                {copiedId === 'code' ? <Check size={11} className="text-primary" /> : <Copy size={11} />}
                {copiedId === 'code' ? 'Copied' : 'Copy code'}
              </button>
              {activeKey ? (
                <>
                  <button
                    type="button"
                    onClick={() => copyText('link', inviteLink)}
                    className="inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary/15"
                  >
                    {copiedId === 'link' ? <Check size={11} /> : <Link2 size={11} />}
                    {copiedId === 'link' ? 'Invite link copied' : 'Copy invite link'}
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText('key', activeKey)}
                    className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    {copiedId === 'key' ? <Check size={11} className="text-primary" /> : <KeyRound size={11} />}
                    {copiedId === 'key' ? 'Key copied' : 'Copy key'}
                  </button>
                </>
              ) : null}
            </div>
          </div>

          {!activeKey ? (
            <form onSubmit={handleUnlockKey} className="space-y-3 border-t border-border/70 p-5 sm:p-6">
              <p className="text-xs text-muted-foreground">
                You joined <span className="font-medium text-foreground">{activeRoom.name}</span>. Paste the invite link or secret key from your friend to decrypt messages on this device.
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={unlockKeyInput}
                  onChange={(e) => setUnlockKeyInput(e.target.value)}
                  placeholder="Paste secret key or invite link"
                  className="h-10 flex-1 rounded-xl border border-border-strong bg-background/60 px-3.5 font-mono text-xs text-foreground outline-none focus-visible:border-primary/60"
                />
                <button type="submit" className={buttonStyles({ size: 'sm' })}>
                  Unlock
                </button>
              </div>
            </form>
          ) : (
            <>
              <div
                ref={listRef}
                role="log"
                aria-live="polite"
                className="scrollbar-none flex max-h-[22rem] min-h-[12rem] flex-col gap-3.5 overflow-y-auto border-t border-border/70 px-5 py-4 sm:px-6"
              >
                {loadingMessages || loadingRooms ? (
                  <div className="flex flex-1 items-center justify-center py-8 text-xs text-muted-foreground">
                    <Loader2 size={16} className="mr-2 animate-spin" />
                    Decrypting room messages…
                  </div>
                ) : messages.length === 0 ? (
                  <div className="flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center">
                    <Lock size={18} className="text-primary" aria-hidden="true" />
                    <p className="text-sm font-medium text-foreground">Room is ready &amp; encrypted</p>
                    <p className="max-w-xs text-xs leading-5 text-muted-foreground">
                      Share the invite link or code with friends. Messages stay encrypted between group members while you watch the live score.
                    </p>
                  </div>
                ) : (
                  messages.map((message) => (
                    <article key={message.id} className={cn('flex items-start gap-3', message.mine && 'flex-row-reverse')}>
                      <InitialsAvatar initials={message.initials || '??'} tone={message.tone || 'ice'} size="sm" />
                      <div
                        className={cn(
                          'min-w-0 max-w-[85%] rounded-2xl border px-3.5 py-2.5',
                          message.mine ? 'border-primary/30 bg-primary/[0.08]' : 'border-border bg-background/45',
                        )}
                      >
                        <div className={cn('flex flex-wrap items-baseline gap-x-2 gap-y-0.5', message.mine && 'justify-end')}>
                          <p className="text-xs font-semibold text-foreground">{message.author}</p>
                          <time dateTime={message.at} className="font-mono text-[10px] leading-none text-subtle-foreground">
                            {shortTime(message.at)}
                          </time>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-5 text-foreground/90">
                          {message.locked ? 'Encrypted message (unable to decrypt with current key)' : message.plaintext}
                        </p>
                      </div>
                    </article>
                  ))
                )}
              </div>

              <form onSubmit={handleSend} className="border-t border-border/70 px-5 py-4 sm:px-6">
                <div className="flex items-end gap-2">
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    disabled={sending || offline}
                    maxLength={500}
                    placeholder={offline ? 'Reconnect to send encrypted message' : 'Send an encrypted message to your group…'}
                    className="h-11 min-w-0 flex-1 rounded-2xl border border-border-strong bg-background/55 px-4 text-sm text-foreground outline-none focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary/50"
                  />
                  <button
                    type="submit"
                    disabled={sending || offline || !draft.trim()}
                    aria-label="Send encrypted message"
                    className={cn(buttonStyles({ size: 'md' }), 'h-11 shrink-0 rounded-2xl px-4 disabled:opacity-45')}
                  >
                    {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                  </button>
                </div>
              </form>
            </>
          )}
        </>
      ) : null}
    </section>
  )
}

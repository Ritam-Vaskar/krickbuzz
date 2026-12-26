'use client'

import { useCallback, useEffect, useState } from 'react'
import { ListTree, Lock, MessageSquare, Radio, TrendingUp, Trophy } from 'lucide-react'
import { useMatchFeed } from '@/hooks/use-match-feed'
import { askMatch, sendChatMessage, submitPrediction } from '@/services/match-centre'
import AskMatchPanel from './ask-match-panel'
import CommentaryPanel from './commentary-panel'
import FanChatPanel from './fan-chat-panel'
import FriendRoomPanel from './friend-room-panel'
import LiveScoreboard from './live-scoreboard'
import MatchHeader from './match-header'
import MatchLeaderboardPanel from './match-leaderboard-panel'
import MatchPreview from './match-preview'
import MatchTabs from './match-tabs'
import PredictionPanel from './prediction-panel'
import ScorecardPanel from './scorecard-panel'

const TAB_DEFINITIONS = [
  { id: 'commentary', label: 'Commentary', icon: Radio },
  { id: 'scorecard', label: 'Scorecard', icon: ListTree },
  { id: 'predictions', label: 'Predictions', icon: TrendingUp },
  { id: 'chat', label: 'Fan Chat', icon: MessageSquare },
  { id: 'friends', label: 'Friend Room', icon: Lock },
  { id: 'leaderboard', label: 'Leaderboard', icon: Trophy },
]

function defaultTabFor(status) {
  if (status === 'live') return 'commentary'
  if (status === 'completed') return 'scorecard'
  return 'predictions'
}

export default function MatchCentreView({ initialSnapshot, source }) {
  const matchId = initialSnapshot.match.id
  const [incomingFriendMessage, setIncomingFriendMessage] = useState(null)
  const [inviteFromUrl, setInviteFromUrl] = useState({ code: '', key: '' })
  const handleFriendRoomMessage = useCallback((message) => {
    setIncomingFriendMessage(message)
  }, [])
  const { snapshot, connection, lastUpdatedAt, isCachedSnapshot, retry, updateSnapshot } = useMatchFeed({
    matchId,
    initialSnapshot,
    onFriendRoomMessage: handleFriendRoomMessage,
  })
  const match = snapshot.match
  const [tab, setTab] = useState(() => defaultTabFor(match.status))

  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const code = (params.get('room') || '').trim().toUpperCase()
    const requestedTab = (params.get('tab') || '').trim()
    const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash
    const hashParams = new URLSearchParams(hash)
    const key = (hashParams.get('key') || '').trim()
    if (code) {
      setInviteFromUrl({ code, key })
      setTab('friends')
    } else if (requestedTab && TAB_DEFINITIONS.some((item) => item.id === requestedTab)) {
      setTab(requestedTab)
    }
  }, [])

  const handleVote = useCallback(
    async (optionId) => {
      const activePrediction = snapshot.prediction
      const { prediction } = await submitPrediction(matchId, optionId, {
        innings: activePrediction?.innings,
        over: activePrediction?.over,
      })
      updateSnapshot((previous) => {
        if (!previous.prediction?.options?.length) {
          return { ...previous, prediction }
        }
        return {
          ...previous,
          prediction: {
            ...previous.prediction,
            userVote: prediction?.userVote ?? optionId,
            status: 'locked',
          },
        }
      })
    },
    [matchId, snapshot.prediction, updateSnapshot],
  )

  const handleSendChat = useCallback(
    async (text) => {
      const { message } = await sendChatMessage(matchId, text)
      updateSnapshot((previous) => {
        const existing = previous.chat || []
        if (existing.some((item) => item.id === message.id)) return previous
        return { ...previous, chat: [...existing, message] }
      })
      return message
    },
    [matchId, updateSnapshot],
  )

  const handleAsk = useCallback((question) => askMatch(matchId, question), [matchId])

  return (
    <div className="shell pb-32 pt-6 sm:pt-9 md:pb-24">
      <MatchHeader
        match={match}
        source={source}
        connection={connection}
        lastUpdatedAt={lastUpdatedAt}
        isCachedSnapshot={isCachedSnapshot}
        onRetry={retry}
      />

      {match.status === 'upcoming' ? (
        <MatchPreview match={match} />
      ) : (
        <LiveScoreboard
          match={match}
          momentum={snapshot.momentum || []}
          isCurrent={connection === 'live' && !isCachedSnapshot}
        />
      )}

      <MatchTabs tabs={TAB_DEFINITIONS} value={tab} onChange={setTab}>
        {tab === 'commentary' ? (
          <CommentaryPanel balls={snapshot.commentary || []} matchStatus={match.status} />
        ) : null}

        {tab === 'scorecard' ? (
          <ScorecardPanel
            scorecard={snapshot.scorecard || []}
            matchStatus={match.status}
            match={match}
          />
        ) : null}

        {tab === 'predictions' ? (
          <PredictionPanel
            prediction={snapshot.prediction}
            match={match}
            onVote={handleVote}
          />
        ) : null}

        {tab === 'chat' ? (
          <FanChatPanel
            matchId={matchId}
            messages={snapshot.chat || []}
            onSend={handleSendChat}
            matchStatus={match.status}
            connection={connection}
          />
        ) : null}

        {tab === 'friends' ? (
          <FriendRoomPanel
            matchId={matchId}
            incomingMessage={incomingFriendMessage}
            inviteCodeFromUrl={inviteFromUrl.code}
            inviteKeyFromUrl={inviteFromUrl.key}
            connection={connection}
          />
        ) : null}

        {tab === 'leaderboard' ? (
          <MatchLeaderboardPanel entries={snapshot.leaderboard || []} match={match} />
        ) : null}
      </MatchTabs>

      <AskMatchPanel match={match} onAsk={handleAsk} />
    </div>
  )
}

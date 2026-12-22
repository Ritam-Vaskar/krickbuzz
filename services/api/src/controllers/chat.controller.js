import { chatService as defaultChatService } from '../services/chat.service.js'

function resolveChatService(req) {
  return req.app?.locals?.chatService ?? defaultChatService
}

export async function listChatMessages(req, res) {
  const { id } = req.validated.params
  const { limit } = req.validated.query ?? {}
  const result = await resolveChatService(req).listMessages({
    matchId: id,
    viewerUserId: req.auth?.userId ?? null,
    limit,
  })
  res.status(200).json(result)
}

export async function postChatMessage(req, res) {
  const { id } = req.validated.params
  const { text } = req.validated.body
  const result = await resolveChatService(req).postMessage({
    matchId: id,
    user: req.auth,
    text,
  })
  res.status(201).json(result)
}

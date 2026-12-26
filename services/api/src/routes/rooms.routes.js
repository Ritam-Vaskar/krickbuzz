import { Router } from 'express'
import {
  createRoom,
  joinRoom,
  listRoomMessages,
  listRooms,
  postRoomMessage,
} from '../controllers/rooms.controller.js'
import { authenticate } from '../middleware/authenticate.js'
import { validate } from '../middleware/validate.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import {
  createRoomSchema,
  joinRoomSchema,
  listRoomsQuerySchema,
  postRoomMessageSchema,
  roomIdParamsSchema,
  roomMessagesQuerySchema,
} from '../validators/rooms.validator.js'

export const roomsRouter = Router()

roomsRouter.use(authenticate)

roomsRouter.get('/', validate({ query: listRoomsQuerySchema }), asyncHandler(listRooms))
roomsRouter.post('/', validate({ body: createRoomSchema }), asyncHandler(createRoom))
roomsRouter.post('/join', validate({ body: joinRoomSchema }), asyncHandler(joinRoom))

roomsRouter.get(
  '/:roomId/messages',
  validate({ params: roomIdParamsSchema, query: roomMessagesQuerySchema }),
  asyncHandler(listRoomMessages),
)
roomsRouter.post(
  '/:roomId/messages',
  validate({ params: roomIdParamsSchema, body: postRoomMessageSchema }),
  asyncHandler(postRoomMessage),
)

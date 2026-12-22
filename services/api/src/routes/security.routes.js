import { Router } from 'express'
import { getCsrfToken } from '../controllers/security.controller.js'

export const securityRouter = Router()

securityRouter.get('/csrf-token', getCsrfToken)

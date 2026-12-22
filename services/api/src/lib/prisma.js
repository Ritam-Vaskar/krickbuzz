import { PrismaClient } from '@prisma/client'
import { env } from '../config/env.js'
import { logger } from './logger.js'

export const prisma = new PrismaClient({
  datasourceUrl: env.databaseUrl,
  log: [
    { emit: 'event', level: 'warn' },
    { emit: 'event', level: 'error' },
  ],
})

prisma.$on('warn', (event) => {
  logger.warn('prisma warning', { target: event.target, message: event.message })
})

prisma.$on('error', (event) => {
  logger.error('prisma error', { target: event.target, message: event.message })
})

export async function connectDatabase() {
  await prisma.$connect()
}

export async function disconnectDatabase() {
  await prisma.$disconnect()
}

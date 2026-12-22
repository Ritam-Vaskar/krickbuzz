import { prisma } from '../lib/prisma.js'

// Public projections never include passwordHash or internal status flags. Only
// authentication lookups select the hash, so callers cannot leak it by accident.
export const publicUserSelect = Object.freeze({
  id: true,
  email: true,
  name: true,
  role: true,
  createdAt: true,
  updatedAt: true,
})

const authenticationUserSelect = Object.freeze({
  ...publicUserSelect,
  passwordHash: true,
  status: true,
  lastLoginAt: true,
})

export function toPublicUser(user) {
  if (!user) return null
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  }
}

export const userRepository = {
  findPublicById(id) {
    return prisma.user.findUnique({ where: { id }, select: publicUserSelect })
  },

  findForAuthentication(email) {
    return prisma.user.findUnique({ where: { email }, select: authenticationUserSelect })
  },

  async existsByEmail(email) {
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
    return user !== null
  },

  create({ name, email, passwordHash, role = 'FAN' }) {
    return prisma.user.create({
      data: { name, email, passwordHash, role },
      select: publicUserSelect,
    })
  },

  touchLastLogin(id) {
    return prisma.user.update({
      where: { id },
      data: { lastLoginAt: new Date() },
      select: { id: true },
    })
  },

  updatePasswordHash(id, passwordHash) {
    return prisma.user.update({
      where: { id },
      data: { passwordHash },
      select: { id: true, updatedAt: true },
    })
  },
}

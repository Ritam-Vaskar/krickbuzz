
FROM node:22-alpine

WORKDIR /app

# Native runtime dependency used by Prisma and native packages
RUN apk add --no-cache openssl

# Copy dependency manifests
COPY package.json package-lock.json ./

# Copy Prisma schema before dependency installation
COPY prisma ./prisma

# Install production dependencies
# postinstall generates Prisma Client
RUN npm ci --omit=dev

# Copy application source
COPY src ./src

# Production configuration
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=4000

# API port
EXPOSE 4000

# Run without root privileges
USER node

CMD ["npm", "start"]

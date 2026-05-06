# backend/Dockerfile
FROM node:20-alpine

# Install pnpm and openssl (required for Prisma)
RUN npm install -g pnpm
RUN apk add --no-cache openssl

WORKDIR /app

# Copy package and lock file
COPY package.json pnpm-lock.yaml ./

# Install dependencies
RUN pnpm install

# Copy Prisma schema and generate client
COPY prisma ./prisma/
RUN pnpm prisma generate

# Copy the rest of the application
COPY . .

# Expose port
EXPOSE 5000

# Start server
CMD ["pnpm", "start"]

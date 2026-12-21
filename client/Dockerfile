# Stage 1: Build the Next.js application
FROM node:22-alpine AS builder

WORKDIR /app

# Declare the build-time argument that will be passed from docker-compose
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_APP_URL

# Install exactly what package-lock.json pins (dev dependencies included, for
# the build)
COPY package*.json ./
RUN npm ci

COPY . .

# Set the environment variable for the build process
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL

# scripts/build.sh is `next build`, retried (up to 4 times) only when
# next/font's Google Fonts download fails, which happens now and then (see the
# script). .next/cache is the compiler's build cache (~110MB) plus build-time
# fetch results; at runtime docker-compose mounts an empty tmpfs over it, so
# leave it out of the image.
RUN sh scripts/build.sh && rm -rf .next/cache


# Stage 2: Create the lean production image
FROM node:22-alpine

# Pick up Alpine fixes published since the base image was built.
RUN apk upgrade --no-cache

WORKDIR /app

# Production dependencies only, then remove the bundled package managers (npm,
# npx, corepack, yarn): nothing runs them at runtime, and npm's own
# dependencies are what image scanners flag. CMD runs next directly for the
# same reason (it also gets SIGTERM itself instead of through npm).
COPY --from=builder /app/package*.json ./
RUN npm ci --omit=dev \
 && npm cache clean --force \
 && rm -rf /usr/local/lib/node_modules /opt/yarn-* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg

COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public

EXPOSE 3000

RUN chown -R node:node /app
USER node
CMD ["node", "node_modules/next/dist/bin/next", "start"]

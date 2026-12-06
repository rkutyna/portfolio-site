FROM node:22-alpine

# Pick up Alpine fixes published since the base image was built.
RUN apk upgrade --no-cache

WORKDIR /app

# Install exactly what package-lock.json pins, then remove the package managers
# the base image bundles (npm, npx, corepack, yarn). Nothing runs them at
# runtime, and npm's own dependencies (cross-spawn, tar, ...) are what image
# scanners flag in these containers.
COPY package*.json ./
RUN npm ci --omit=dev \
 && npm cache clean --force \
 && rm -rf /usr/local/lib/node_modules /opt/yarn-* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg

COPY . .
RUN mkdir -p uploads && chown -R node:node /app

EXPOSE 3001

USER node
CMD ["node", "index.js"]

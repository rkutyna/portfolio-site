# Photo conversion worker (isolated)
FROM node:22-alpine

WORKDIR /app

# perl + libc6-compat: exiftool-vendored. poppler-utils: pdftoppm, used to
# rasterise the resume PDF into page images. libheif-tools: heif-dec, with the
# libde265 HEVC decoder that sharp's prebuilt binaries lack (iPhone HEICs).
# libraw-tools: dcraw_emu, for RAWs without a usable embedded preview.
# These decode untrusted files, so upgrade the base first and refuse a build
# that would ship the LibRaw (CVE-2026-20884, CVE-2026-24450) or perl
# (CVE-2026-8376, CVE-2026-13221) releases with known code-execution bugs.
RUN apk upgrade --no-cache \
 && apk add --no-cache 'perl>=5.42.3' libc6-compat poppler-utils libheif-tools \
      'libraw-tools>=0.22.2'

# Install exactly what package-lock.json pins, then remove the bundled package
# managers (see server/Dockerfile).
COPY package*.json ./
RUN npm ci --omit=dev \
 && npm cache clean --force \
 && rm -rf /usr/local/lib/node_modules /opt/yarn-* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg

COPY worker.js derivatives.js resume.js ./

RUN mkdir -p /app/uploads && chown -R node:node /app

USER node
CMD ["node", "worker.js"]

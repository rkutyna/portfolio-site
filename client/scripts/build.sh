#!/bin/sh
# `next build`, retried when next/font's Google Fonts download is what failed.
#
# next/font/google fetches every family's CSS from Google at build time. Now
# and then Google answers a variable font with a dynamically generated
# `fonts.gstatic.com/l/font?kit=...` URL instead of a `.woff2` file, and Next
# 15's loader (loader.js: `/\.(woff|woff2|eot|ttf|otf)$/.exec(url)[1]`) throws
# "Cannot read properties of null (reading '1')". Seen with Jost and Nunito
# Sans; asking again a moment later gets the normal file. Next 16 reads the
# extension from the CSS instead, so this can go when the client moves to it.
#
# Any other build error fails at once: only a next/font error is retried.
# POSIX sh (the Docker builder is node:22-alpine, whose sh is busybox).
set -u
attempts=${BUILD_ATTEMPTS:-4}
log=${TMPDIR:-/tmp}/next-build.$$.log
i=1
while :; do
  if npx --no-install next build >"$log" 2>&1; then
    cat "$log"; rm -f "$log"; exit 0
  fi
  cat "$log"
  if [ "$i" -ge "$attempts" ] || ! grep -q 'An error occurred in `next/font`' "$log"; then
    rm -f "$log"; exit 1
  fi
  echo "build.sh: next/font could not fetch a Google font (attempt $i of $attempts); retrying in 5 s" >&2
  i=$((i + 1))
  sleep 5
done

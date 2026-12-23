#!/bin/sh
# Builds and signs a release. The private key has to lie outside of the repository. It is created
# once with: scripts/release.sh --new-key /path/outside/release.key
set -eu
cd -- "$(dirname -- "$0")/.."
exec node scripts/release.mjs "$@"

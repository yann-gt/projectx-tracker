#!/usr/bin/env bash
# Makes the copy of the tracker that is published (public repository + GitHub Pages).
# The copy leaves out everything that belongs to the team's own project: the plan, the
# demo built from it, who-is-who files and anything local. Run it again after any change
# to the tracker, then commit and push inside the copy.
#
#   scripts/make-public-copy.sh [destination]      default: ../github/projectx-tracker
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
dest="${1:-$here/../github/projectx-tracker}"
dest="$(realpath -m "$dest")"
case "$dest/" in "$here"/*) echo "The destination must be outside the tracker folder." >&2; exit 1 ;; esac
mkdir -p "$dest"

# Only ever empty a folder that is new or is already a copy of this tracker.
if [ -n "$(ls -A "$dest")" ]; then
  if [ ! -f "$dest/package.json" ] || ! cmp -s <(grep -m1 '"name"' "$here/package.json") <(grep -m1 '"name"' "$dest/package.json"); then
    echo "$dest is not empty and is not a copy of this tracker. Nothing was changed." >&2
    exit 1
  fi
  find "$dest" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
fi

tar -C "$here" -c \
  --exclude=./node_modules --exclude=./dist --exclude=./ci --exclude=./.git \
  --exclude=./scripts/.cache --exclude='.wrangler' --exclude='.DS_Store' --exclude='*.local' \
  --exclude=./public/demo \
  --exclude='./plan/umbrella.*' --exclude='./plan/*.local.json' --exclude='./plan/*.import.json' \
  --exclude=./scripts/build-umbrella-plan.py --exclude=./scripts/umbrella.test.mjs \
  --exclude=./auth/bluehost/gh-oauth-config.php \
  . | tar -C "$dest" -x

mkdir -p "$dest/.github/workflows"
cp "$here/ci/deploy.yml" "$dest/.github/workflows/deploy.yml"

# Last check: stop if something private got through.
bad="$(cd "$dest" && find . -path ./.git -prune -o -type f \( \
  -path './public/demo/*' -o -name 'umbrella.*' -o -name '*.local.json' -o -name '*.import.json' \
  -o -name 'gh-oauth-config.php' -o -name '*.env' -o -name 'build-umbrella-plan.py' \) -print)"
if [ -n "$bad" ]; then
  echo "These files must not be published; the copy is not safe to push:" >&2
  echo "$bad" >&2
  exit 1
fi

echo "Public copy ready in $dest:"
(cd "$dest" && find . -path ./.git -prune -o -type f -print | sort)

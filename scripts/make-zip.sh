#!/bin/bash
# Builds handover/invictus-secret-santa.zip from a fixed list of files, then checks it holds no secrets.
set -euo pipefail
cd "$(dirname "$0")/.."

NAME=invictus-secret-santa
ZIP="$PWD/handover/$NAME.zip"
PASSWORD_FILE="$PWD/handover/organiser-password.txt"
[ -s "$PASSWORD_FILE" ] || { echo "No password file, so the zip cannot be checked."; exit 1; }

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
mkdir "$WORK/$NAME"

for item in app components lib scripts package.json package-lock.json tsconfig.json next.config.ts \
  eslint.config.mjs vercel.json .gitignore README.md DEPLOY.md; do
  [ -e "$item" ] || { echo "Missing: $item"; exit 1; }
  cp -R "$item" "$WORK/$NAME/"
done
[ -f next-env.d.ts ] && cp next-env.d.ts "$WORK/$NAME/"
if [ -d public ] && [ -n "$(ls -A public)" ]; then cp -R public "$WORK/$NAME/"; fi
find "$WORK" \( -name .DS_Store -o -name '._*' \) -delete

rm -f "$ZIP"
(cd "$WORK" && zip -qrX "$ZIP" "$NAME")

fail() { rm -f "$ZIP"; echo "Stopped, zip removed: $1"; exit 1; }

# Check what is really in the archive, not what was meant to be.
LIST=$(unzip -Z1 "$ZIP")
if grep -qE '(^|/)(\.env[^/]*|handover|\.local-redis|node_modules|\.next|\.claude|\.vercel|__MACOSX)(/|$)|password[^/]*\.txt$' <<<"$LIST"; then
  fail "a private file is in it"
fi
mkdir "$WORK/check"
unzip -q "$ZIP" -d "$WORK/check"
# Look for the password with and without dashes. -f keeps it out of the process list.
tr -d ' \r\n' < "$PASSWORD_FILE" > "$WORK/patterns"; echo >> "$WORK/patterns"
tr -d ' \r\n-' < "$PASSWORD_FILE" >> "$WORK/patterns"; echo >> "$WORK/patterns"
if grep -rqF -f "$WORK/patterns" "$WORK/check"; then fail "the organiser password is in it"; fi

echo "Zip is ready: handover/$NAME.zip ($(grep -vc '/$' <<<"$LIST") files, no secrets found)"

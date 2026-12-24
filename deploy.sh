#!/bin/sh
# Test, build and publish the app to GitHub Pages (the gh-pages branch).   ./deploy.sh
set -e
cd "$(dirname "$0")"
OWNER=kalebwf
[ "$(gh api user --jq .login)" = "$OWNER" ] || { echo "Switch GitHub account first: gh auth switch --user $OWNER"; exit 1; }
npm test
npm run build
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
cp -R dist/. "$TMP"
NAME=$(git config user.name)
EMAIL=$(git config user.email)
URL=$(git remote get-url origin)
REV=$(git rev-parse --short HEAD)
cd "$TMP"
git init -q -b gh-pages
git add -A
git -c user.name="$NAME" -c user.email="$EMAIL" commit -q -m "Publish $REV"
git -c credential.helper= -c credential.helper='!gh auth git-credential' push -q --force "$URL" gh-pages
echo "Published. Live in a minute or two at https://$OWNER.github.io/fret-trainer/"

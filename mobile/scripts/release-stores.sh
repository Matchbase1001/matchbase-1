#!/usr/bin/env bash
# Builds Matchbase for the App Store and Google Play on Expo's servers.
#
# Run from Terminal on your Mac:
#   cd ~/Desktop/"Matchbase updates"/matchbase/mobile && bash scripts/release-stores.sh
#
# You type your own Expo and Apple sign-ins when asked; nothing is saved here.
set -euo pipefail
cd "$(dirname "$0")/.."
EAS="npx --yes eas-cli@latest"

step() { printf '\n\033[1;34m▶ %s\033[0m\n' "$1"; }

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js isn't installed. Install the LTS version from https://nodejs.org, then run this again."
  exit 1
fi

step "1/5  Installing the app's packages (first time takes a few minutes)"
npm ci --no-audit --no-fund

step "2/5  Expo sign-in"
echo "Checking whether you're already signed in (the first time also downloads Expo's tool)…"
if ! $EAS whoami; then
  $EAS login --browser
fi
echo "Signed in to Expo as: $($EAS whoami)"

step "3/5  Linking this app to your Expo account (creates the 'matchbase' project the first time)"
if ! grep -q '"projectId"' app.json; then
  $EAS init
fi

step "4/5  iPhone build → uploaded to App Store Connect (TestFlight)"
echo "If asked, sign in with your Apple Developer account and let Expo create the certificates."
$EAS build --platform ios --profile production --auto-submit

step "5/5  Android build (.aab for Google Play)"
echo "If asked to generate a new Android keystore, answer Yes. Expo stores it safely for future updates."
$EAS build --platform android --profile production

echo
echo "Done. iPhone: App Store Connect → TestFlight shows the build in ~10–30 minutes."
echo "Android: download the .aab from the build page above; it goes into Google Play Console."

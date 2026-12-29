#!/usr/bin/env bash
# Makes the key every FSB for Android release is signed with and gives GitHub Actions a copy, so that an
# android-v* tag publishes a signed APK. Run it in your own terminal: it asks for the key's password and
# never prints it. Running it again is safe. It uses the key that is already there.
#
#   bash android/scripts/setup-release-signing.sh                     this repository
#   bash android/scripts/setup-release-signing.sh --repo OWNER/NAME   the same key for another one
set -euo pipefail

repo=fullselfbrowsing/FSB
environment=android-release
tags='android-v*'
key="$HOME/keys/fsb-release.p12"

die() { echo "$*" >&2; exit 1; }

if [ "${1:-}" = --repo ] && [ -n "${2:-}" ]; then repo="$2"; shift 2; fi
[ $# -eq 0 ] || die "Usage: bash android/scripts/setup-release-signing.sh [--repo OWNER/NAME]"

for tool in gh keytool openssl; do command -v "$tool" > /dev/null || die "$tool is not installed."; done
gh auth status > /dev/null 2>&1 || die "Sign in to GitHub first: gh auth login"
[ "$(gh api "repos/$repo" --jq .permissions.admin)" = true ] || die "Your GitHub account is not an admin of $repo."

# The fingerprint GitHub has from an earlier run. Only "not found" means there is none.
if ! known="$(gh api "repos/$repo/environments/$environment/variables/ANDROID_CERT_SHA256" --jq .value 2>&1)"; then
  case "$known" in *"HTTP 404"*) known= ;; *) die "GitHub did not answer: $known" ;; esac
fi

if [ -e "$key" ]; then
  echo "Using the key at $key."
  read -rs -p "Its password: " FSB_KEY_PASSWORD; echo
  export FSB_KEY_PASSWORD
else
  [ -z "$known" ] || die "$repo already has a release key, but $key is not on this computer.
Restore it from your backup. An app signed with a new key cannot update the ones people have."
  echo "Making the release key at $key."
  read -rs -p "Choose a password, 12 characters or more: " FSB_KEY_PASSWORD; echo
  read -rs -p "Type it again: " again; echo
  [ "${#FSB_KEY_PASSWORD}" -ge 12 ] || die "That is shorter than 12 characters. Nothing was made."
  [ "$FSB_KEY_PASSWORD" = "$again" ] || die "The two passwords differ. Nothing was made."
  export FSB_KEY_PASSWORD
  [ -d "$HOME/keys" ] || mkdir -m 700 "$HOME/keys"
  (umask 077 && keytool -genkeypair -keystore "$key" -storetype PKCS12 -storepass:env FSB_KEY_PASSWORD \
    -alias fsb -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Full Self Browsing" 2> /dev/null) \
    || die "keytool could not make the key. It needs a JDK."
fi

certificate="$(keytool -exportcert -keystore "$key" -storepass:env FSB_KEY_PASSWORD -alias fsb 2> /dev/null \
  | openssl dgst -sha256 | awk '{print $NF}')" || die "That password does not open $key."
[ -z "$known" ] || [ "$known" = "$certificate" ] || die "$repo already has a different release key. Nothing was changed.
An app signed with this one cannot update the ones people have.
On GitHub: $known
Here:      $certificate"

# Only a release tag may use the key. An environment that is set up already keeps its settings.
rules="$(gh api "repos/$repo/environments/$environment/deployment-branch-policies" \
  --jq '.branch_policies[] | select(.type == "tag") | .name' 2> /dev/null || true)"
if ! grep -qxF "$tags" <<< "$rules"; then
  gh api -X PUT "repos/$repo/environments/$environment" --input - > /dev/null \
    <<< '{"deployment_branch_policy": {"protected_branches": false, "custom_branch_policies": true}}'
  gh api -X POST "repos/$repo/environments/$environment/deployment-branch-policies" \
    -f name="$tags" -f type=tag > /dev/null
fi
gh variable set ANDROID_CERT_SHA256 --repo "$repo" --env "$environment" --body "$certificate"
base64 < "$key" | gh secret set ANDROID_KEYSTORE_BASE64 --repo "$repo" --env "$environment"
printf %s "$FSB_KEY_PASSWORD" | gh secret set ANDROID_KEYSTORE_PASSWORD --repo "$repo" --env "$environment"

cat <<END

Done. $repo has the key, for its $tags release tags only.

Certificate SHA-256, which Google's developer console asks for:
$(sed 's/../&:/g; s/:$//' <<< "$certificate" | tr a-f A-F)

Back up $key and its password now, for example in your password manager.
GitHub cannot give them back, and without them nobody who has the app can update it.
END

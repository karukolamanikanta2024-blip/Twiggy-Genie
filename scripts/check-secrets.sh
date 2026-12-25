#!/usr/bin/env bash
# Fails if anything that looks like a secret is about to be committed.
# Run from the repository root:  bash scripts/check-secrets.sh
set -u
cd "$(dirname "$0")/.."

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "Run 'git init' first; this check looks at the files git would commit."
  exit 2
fi

files=$(git ls-files --cached --others --exclude-standard)
status=0

if echo "$files" | grep -E '(^|/)\.env($|\.)' | grep -v '\.env\.example$' | grep -q .; then
  echo "FAIL: an .env file is not ignored:"; echo "$files" | grep -E '(^|/)\.env($|\.)' | grep -v '\.env\.example$'; status=1
fi

scan() { # label, regex
  hits=$(echo "$files" | grep -v '^scripts/check-secrets.sh$' | xargs -r grep -InE "$2" 2>/dev/null)
  if [ -n "$hits" ]; then echo "FAIL: $1"; echo "$hits" | head -5; status=1; fi
}

scan "Google API key"                 'AIza[0-9A-Za-z_-]{35}'
scan "OpenAI-style secret key"        'sk-[A-Za-z0-9]{20,}'
scan "Twiggy bearer token"            'tw_[A-Za-z0-9_-]{43}'
scan "GEMINI_API_KEY with a value"    '^[[:space:]]*(export[[:space:]]+)?GEMINI_API_KEY=[^[:space:]#]+'
scan "database URL with a remote host and password" 'postgres(ql)?://[^:/@[:space:]]+:[^@[:space:]]+@[^/[:space:]]*[a-z0-9-]+\.[a-z]{2,}'

if [ "$status" -eq 0 ]; then echo "OK: no secrets found in $(echo "$files" | wc -l | tr -d ' ') files."; fi
exit $status

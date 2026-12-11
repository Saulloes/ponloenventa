#!/bin/sh
# Revisa lo que se va a subir (repo público) en busca de llaves o datos privados.
# Uso: sh scripts/check-secrets.sh            (revisa el commit/diff preparado)
#      sh scripts/check-secrets.sh --all      (revisa todos los archivos del repo)
set -e
if [ "$1" = "--all" ]; then FILES=$(git ls-files); else FILES=$(git diff --cached --name-only --diff-filter=ACM; git diff --name-only origin/main..HEAD 2>/dev/null); fi
PATTERNS='AIza[0-9A-Za-z_-]{30,}|sk-ant-[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z]{32,}|ghp_[0-9A-Za-z]{30,}|gho_[0-9A-Za-z]{30,}|xox[bap]-[0-9A-Za-z-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|"private_key"|ya29\.[0-9A-Za-z_-]{20,}'
FOUND=0
# Autor: en este repo público los commits salen solo con el correo noreply de GitHub.
OKMAIL='Saulloes@users.noreply.github.com'
[ "$(git config user.email)" = "$OKMAIL" ] || { echo "AUTOR: git config user.email no es $OKMAIL"; FOUND=1; }
BAD=$(git log origin/main..HEAD --format='%h %ae %ce' 2>/dev/null | awk -v ok="$OKMAIL" '$2!=ok || $3!=ok {print $1}')
[ -z "$BAD" ] || { echo "AUTOR: commits por subir con otro correo:" $BAD; FOUND=1; }
for f in $(echo "$FILES" | sort -u); do
  [ -f "$f" ] || continue
  case "$f" in *.jpg|*.jpeg|*.png|*.mp4|*.woff|*.woff2|package-lock.json|scripts/check-secrets.sh) continue;; esac
  if grep -EnI "$PATTERNS" "$f" >/dev/null 2>&1; then echo "POSIBLE SECRETO: $f"; grep -EnoI "$PATTERNS" "$f" | sed -E 's/(:[^:]{6})[^:]*$/\1…/' ; FOUND=1; fi
  case "$f" in .env|.env.local|*.pem|*credentials*|*secret*) echo "ARCHIVO SENSIBLE: $f"; FOUND=1;; esac
done
[ $FOUND = 0 ] && echo "OK: sin secretos detectados" || { echo "ALTO: revisa antes de subir"; exit 1; }

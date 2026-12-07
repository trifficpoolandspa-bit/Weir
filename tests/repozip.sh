#!/bin/sh
# Build each commit zip from what that repo actually needs: every file of ours
# that is missing there or differs from what is there. Checked against GitHub
# itself, never against a local guess at what was committed.
cd "$(dirname "$0")/.."
build(){
  REPO="$1"; DIR="$2"; ZIP="$3"
  OUT="/tmp/gh-$REPO"; rm -rf "$OUT"; mkdir -p "$OUT"; NEED=""
  for f in "$DIR"/*; do
    n=$(basename "$f")
    code=$(curl -s -o "$OUT/$n" -w "%{http_code}" "https://raw.githubusercontent.com/trifficpoolandspa-bit/$REPO/main/$n")
    if [ "$code" != "200" ]; then NEED="$NEED $n"; continue; fi
    cmp -s "$f" "$OUT/$n" || NEED="$NEED $n"
  done
  NEED=$(echo $NEED)
  rm -f "$ZIP"
  if [ -z "$NEED" ]; then echo "$REPO: up to date, nothing to commit"; return; fi
  (cd "$DIR" && zip -q "$ZIP" $NEED)
  echo "$REPO needs $(echo $NEED | wc -w) file(s):"
  echo "$NEED" | tr ' ' '\n' | sed 's/^/  /'
}
build Weir pkg2/live /home/claude/Weir-commit.zip
build Weir-Beta pkg2/beta /home/claude/Weir-Beta-commit.zip

#!/bin/sh
# Pull every file from a GitHub repo and say which of ours differ or are missing there.
# Usage: sh tools/repocheck.sh Weir pkg2/live   |   sh tools/repocheck.sh Weir-Beta pkg2/beta
REPO="$1"; DIR="$2"
OUT="/tmp/gh-$REPO"
rm -rf "$OUT"; mkdir -p "$OUT"
for f in "$DIR"/*; do
  n=$(basename "$f")
  code=$(curl -s -o "$OUT/$n" -w "%{http_code}" "https://raw.githubusercontent.com/trifficpoolandspa-bit/$REPO/main/$n")
  if [ "$code" != "200" ]; then rm -f "$OUT/$n"; echo "MISSING  $n"; continue; fi
  cmp -s "$f" "$OUT/$n" || echo "DIFFERS  $n"
done

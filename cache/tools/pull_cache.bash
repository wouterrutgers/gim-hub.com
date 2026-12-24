#!/bin/bash

set -euo pipefail

cache=$(curl --fail --silent --show-error https://archive.openrs2.org/caches.json | jq -r '
[ .[] | select(.game == "oldschool" and .environment == "live" and .language == "en" and (.sources | contains(["Jagex"])) and .size != null) ] |
sort_by(.id) | last
')

CACHE_ID=$(echo $cache | jq -r '.id')

echo "CACHE_ID $CACHE_ID"

curl --fail --show-error -o cache/xteas.json https://archive.openrs2.org/caches/runescape/$CACHE_ID/keys.json
curl --fail --show-error -o cache/disk.zip https://archive.openrs2.org/caches/runescape/$CACHE_ID/disk.zip

unzip -o cache/disk.zip -d cache
printf '%s\n' "$cache" > cache/metadata.json

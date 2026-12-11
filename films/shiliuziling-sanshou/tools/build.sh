#!/bin/sh
set -e
D="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$D/build"
swiftc -O -o "$D/build/render" "$D/src/util.swift" "$D/src/assets.swift" "$D/src/meshes.swift" "$D/src/scenes.swift" "$D/src/main.swift"

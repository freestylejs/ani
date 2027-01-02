echo "OBS head $(git rev-parse HEAD)"; pnpm run 2>&1 | head -60
for c in check ts:typecheck test:coverage; do echo "OBS ===== $c"; pnpm run $c > /tmp/o.txt 2>&1; echo "OBS $c exit $?"; tail -25 /tmp/o.txt | sed 's/^/OBS /'; done; exit 0

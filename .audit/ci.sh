cat > /tmp/ci.sh <<'X'
git checkout -q 965d6a64~1
git log -1 --format=%h
pnpm install --frozen-lockfile >/dev/null 2>&1
for s in "check" "test:spec" "test:reference" "test:source-link" "ts:typecheck" "build" "surface:check" "test:surface" "surface:gate" "test:coverage" "test:bench-layout" "test:browser-harness" "test:release" "test:react18"; do
  pnpm $s > /tmp/o.txt 2>&1; c=$?; echo "OBS STEP $s exit $c"; [ $c = 0 ] || tail -40 /tmp/o.txt | cut -c1-300
done
git status --short | head
X
bash /tmp/ci.sh
exit 0

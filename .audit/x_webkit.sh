git checkout -q --detach 5922a336 && git clean -fdq -e node_modules tests .audit
pnpm exec playwright install --with-deps webkit >/dev/null 2>&1
echo "OBS clean at $(git log -1 --format=%h)"; pnpm test:browser --browser webkit 2>&1 | grep -E "^FAIL|passed,|XFAIL" | sed 's/^/OBS /'; exit 0

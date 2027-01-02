pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
git fetch -q origin feat/ani-final-api; git checkout -q 965d6a64~1 -- tests 2>&1
git status --short | head -5
pnpm test:browser --browser chromium > /tmp/o.txt 2>&1
echo "OBS suite"
grep -aE -A12 '^ *(.\[[0-9;]*m)*FAIL' /tmp/o.txt | cut -c1-600 | head -80
tail -3 /tmp/o.txt
exit 0

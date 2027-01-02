pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
run() { echo "OBS ===== $1 $2"; pnpm test:browser --browser chromium --case "$2" 2>&1 | grep -v "console.error\|^$\|^>"; }
run new judge19:P_AROUND; run new judge17:E_MODEL3; run new judge17:E_MODEL3
for c in 60c71ef7:prev da5f736b:base; do git checkout -q ${c%%:*} -- packages; run ${c##*:} judge19:P_AROUND; done; git checkout -q HEAD -- packages
git apply .audit/fix4.diff || echo "OBS patch failed"
run fix4 judge19:P_AROUND; run fix4 judge17:E_MODEL3; run fix4 judge17:E_MODEL3
exit 0

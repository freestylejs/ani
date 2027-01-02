pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
run() { echo "OBS ===== $1 $2"; pnpm test:browser --browser chromium --case "$2" 2>&1 | grep -v "console.error\|^$\|^>"; }
for k in P_RENDER P_DRIFT P_RANDOM; do run new judge19:$k; done
for c in 60c71ef7:prev da5f736b:base; do git checkout -q ${c%%:*} -- packages; for k in P_RENDER P_DRIFT P_RANDOM P_SCROLL; do run ${c##*:} judge19:$k; done; done; git checkout -q HEAD -- packages
git apply .audit/fix4.diff || echo "OBS patch failed"
for k in P_RENDER P_DRIFT P_RANDOM P_SWAP P_SOLID P_SCROLL; do run fix4 judge19:$k; done; run fix4 judge14:M_TIME
exit 0

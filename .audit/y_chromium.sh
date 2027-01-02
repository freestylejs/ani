pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
run() { echo "OBS ===== $1 $2"; pnpm test:browser --browser chromium --case "$2" 2>&1 | grep -v "console.error\|^$\|^>"; }
run new judge19:P_AROUND; run new judge14:M_TIME
for c in 60c71ef7:prev da5f736b:base; do git checkout -q ${c%%:*} -- packages; run ${c##*:} judge19:P_AROUND; run ${c##*:} judge14:M_TIME; done; git checkout -q HEAD -- packages
git apply .audit/fix4.diff || echo "OBS patch failed"
run fix4 judge19:P_AROUND; for k in B_SET E_MODEL3 S_MODEL; do run fix4 judge17:$k; done; run fix4 react_layout:\*; run fix4 solid:\*; run fix4 layout_group:\*
exit 0

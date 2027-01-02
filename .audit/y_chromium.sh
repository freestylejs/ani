pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
run() { echo "OBS ===== $1 $2"; pnpm test:browser --browser chromium --case "$2" 2>&1 | grep -v "console.error\|^$\|^>"; }
for k in P_KEEP P_SOLID; do run new judge19:$k; done
git checkout -q da5f736b -- packages; for k in P_KEEP P_SOLID; do run base judge19:$k; done; git checkout -q HEAD -- packages
git apply .audit/fix3.diff || echo "OBS patch failed"
for k in judge19:P_KEEP judge19:P_SOLID judge19:P_SWAP judge19:P_SCROLL judge19:P_3D judge19:P_BARS judge19:P_SIDE; do run fix3 $k; done
exit 0

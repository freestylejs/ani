pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
git apply .audit/fix2.diff && echo applied
set -f; for k in judge17:B_SET judge17:S_MODEL judge17:S_CARRIED judge17:E_SHADOW judge17:V_SCROLL judge17:E_ENDS judge17:E_MODEL3 judge17:C_COST judge17:E_PAUSED; do
echo "OBS ===== fix2 $k"
pnpm test:browser --browser chromium --case "$k" 2>&1 | grep -v console.error
done; set +f
exit 0

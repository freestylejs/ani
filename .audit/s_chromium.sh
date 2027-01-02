pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
git apply .audit/fix2.diff && echo applied; pnpm ts:typecheck 2>&1 | tail -5
set -f; for k in layout_audit:* react_layout:* solid:* judge14:M_TRANS judge16:L_OWN judge16:L_LONG judge16:L_BACK judge16:U_CACHE judge16:U_LOAD judge16:U_SOLID judge7:R_POPS judge7:R_MODEL_POP; do
echo "OBS ===== fix2 $k"
pnpm test:browser --browser chromium --case "$k" 2>&1 | grep -v console.error
done; set +f
exit 0

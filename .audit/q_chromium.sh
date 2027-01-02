pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
git apply .audit/fix.diff && echo applied; pnpm ts:typecheck 2>&1 | tail -5
set -f; for k in layout_audit:* react_layout:* judge14:M_TRANS judge16:L_OWN judge16:L_LONG judge16:L_BACK judge16:U_ANIM judge16:U_LEFT; do
echo "OBS ===== $k"
pnpm test:browser --browser chromium --case "$k" 2>&1 | grep -v console.error
done
exit 0

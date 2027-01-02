pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
run() { echo "OBS ===== $1 $2"; pnpm test:browser --browser chromium --case "$2" 2>&1 | grep -v "console.error\|^$\|^>"; }
run new "layout_audit:*"; run new judge17:B_SET
git apply .audit/fix3.diff || echo "OBS patch failed"
for k in "layout_audit:*" "react_layout:*" "solid:*" judge17:B_SET judge17:E_MODEL3 judge17:E_LOST judge17:E_PAUSED judge17:S_CARRIED judge17:S_MODEL judge17:V_SCROLL judge16:U_SOLID judge14:M_TRANS judge14:M_TIME judge6:R_MODEL_POP judge7:R_BARS judge16:U_CACHE; do run fix3 "$k"; done
exit 0

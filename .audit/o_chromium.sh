pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
for c in judge16:U_ANIM judge16:U_LEFT judge16:L_OWN judge16:L_BACK judge16:L_LONG judge16:L_LONG_SOLID judge16:L_SOLID judge16:U_LOAD judge16:U_CACHE judge16:U_SOLID judge14:M_TRANS judge14:M_RULES judge14:M_KIDS judge16:I_STEPS; do
echo "OBS ===== $c"
pnpm test:browser --browser chromium --case $c 2>&1 | grep -v console.error
done
exit 0

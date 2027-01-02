pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
for c in E_RACE E_SHADOW E_PAGE V_SCROLL S_CARRIED C_COST E_MODEL S_MODEL; do
echo "OBS ===== $c"
pnpm test:browser --browser chromium --case judge17:$c 2>&1 | grep -v console.error
done
exit 0

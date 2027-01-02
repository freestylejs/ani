pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
for c in head fix2; do [ $c = fix2 ] && git apply .audit/fix2.diff; for k in judge14:M_TIME judge7:R_BARS judge14:M_KIDS judge17:E_RACE judge17:E_PAGE; do echo "OBS ===== $c $k"; pnpm test:browser --browser chromium --case $k 2>&1 | grep -v console.error; done; done; exit 0

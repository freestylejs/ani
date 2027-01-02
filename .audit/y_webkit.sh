pnpm exec playwright install --with-deps webkit >/dev/null 2>&1
run() { echo "OBS ===== $1 $2"; pnpm test:browser --browser webkit --case "$2" 2>&1 | grep -v "console.error\|^$\|^>"; }
for i in 1 2 3; do run new judge17:E_SIX; run new judge17:E_SIXC; done
exit 0

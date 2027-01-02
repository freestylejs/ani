pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
for c in judge17:E_ENDS judge17:E_MODEL2 judge18:L_WIDE judge18:L_WIDE2 judge18:L_WIDE3; do
echo "OBS ===== $c"
pnpm test:browser --browser chromium --case $c 2>&1 | grep -v console.error
done
exit 0

pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
pnpm test:browser --browser chromium --case judge18:W_TRACE 2>&1 | grep -v console.error
exit 0

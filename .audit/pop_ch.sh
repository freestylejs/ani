sed -i "s/^const MODULES = \[/const MODULES = [\n 'judge16', 'judge17', 'judge18', 'judge19', 'probe_wk2',/" tests/browser/run.ts
pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
pnpm test:browser --browser chromium --case "layout_audit:*" 2>&1 | grep -v "console.error" | cut -c1-9000
pnpm test:browser --browser chromium --case "probe_wk2:*" --case judge16:U_ANIM --case judge16:U_LEFT --case "judge19:*" 2>&1 | grep -v "console.error" | cut -c1-9000
pnpm test:browser --browser chromium --case judge17:B_SET --case judge17:E_MODEL3 --case judge17:S_MODEL --case judge17:C_COST --case judge17:S_CARRIED 2>&1 | grep -v "console.error" | cut -c1-9000

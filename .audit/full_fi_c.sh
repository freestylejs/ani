pnpm exec playwright install --with-deps firefox >/dev/null 2>&1
sudo apt-get install -y xvfb >/dev/null 2>&1
pnpm test:browser --browser firefox --case 'ios_quality:*' --case 'regressions:*' --case 'waapi:*' --case 'motion:*' --case 'motion_fuzz:*' --case 'layout_audit:*' --case 'motion_bindings:*' --case 'final_gate:*' --case 'ios_beds:*' > /tmp/b.txt 2>&1; tail -3 /tmp/b.txt; grep -aA12 '^FAIL\|^KNOWN' /tmp/b.txt | cut -c1-900 | head -300

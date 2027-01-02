pnpm exec playwright install --with-deps firefox >/dev/null 2>&1
sudo apt-get install -y xvfb >/dev/null 2>&1
pnpm test:browser --browser firefox --case 'core:*' --case 'react:*' --case 'vue:*' --case 'solid:*' --case 'layout:*' --case 'layout_spring:*' --case 'layout_meas:*' --case 'layout_drive:*' --case 'layout_s4:*' --case 'layout_alloc:*' > /tmp/b.txt 2>&1; tail -3 /tmp/b.txt; grep -aA12 '^FAIL\|^KNOWN' /tmp/b.txt | cut -c1-900 | head -300

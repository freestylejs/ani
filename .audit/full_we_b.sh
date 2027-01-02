pnpm exec playwright install --with-deps webkit >/dev/null 2>&1
pnpm test:browser --browser webkit --case 'layout_ops:*' --case 'layout_soak:*' --case 'tier0:*' --case 'react_layout:*' --case 'acceptance:*' --case 'showcase:*' --case 'qualification:*' --case 'gesture:*' --case 'scroll_binding:*' > /tmp/b.txt 2>&1; tail -3 /tmp/b.txt; grep -aA12 '^FAIL\|^KNOWN' /tmp/b.txt | cut -c1-900 | head -300

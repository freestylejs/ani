pnpm exec playwright install --with-deps firefox >/dev/null 2>&1
sudo apt-get install -y xvfb >/dev/null 2>&1
pnpm test:browser --browser firefox --case 'ios_touch_beds:*' --case 'ios_native:*' --case 'fp_corpus:*' --case 'layout_seq:*' --case 'layout_seq_r18:*' --case 'react_layout_r18:*' --case 'acceptance_r18:*' --case 'acceptance_rc:*' --case 'acceptance_r18c:*' > /tmp/b.txt 2>&1; tail -3 /tmp/b.txt; grep -aA12 '^FAIL\|^KNOWN' /tmp/b.txt | cut -c1-900 | head -300

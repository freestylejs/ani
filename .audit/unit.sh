pnpm exec vitest run > /tmp/unit.txt 2>&1
sed 's/\x1b\[[0-9;]*m//g' /tmp/unit.txt > /tmp/u2.txt
grep -aE "^ *(Test Files|Tests) " /tmp/u2.txt
grep -a "^ *FAIL" /tmp/u2.txt | awk '{print $2}' | sort | uniq -c
echo "== errors"
grep -aE "^[A-Za-z]*Error:" /tmp/u2.txt | cut -c1-300 | sort | uniq -c | sort -rn | head -40
echo "== detail"
awk '/Failed Tests/{g=1} !g{next} /^ *FAIL/{w=/web\/src|ordering|xdev|zz_audit|server\.test/} !w' /tmp/u2.txt | grep -av "^ *at " | cut -c1-300 | head -700

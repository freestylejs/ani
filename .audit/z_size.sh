git checkout -q --detach 5922a336 && git clean -fdq -e node_modules -e .audit; git fetch -q --depth=1 origin 74d7b49bad9f9abb6f7ded1828fd7e55d3428299 || true
export ANI_SIZE_BASE=74d7b49bad9f9abb6f7ded1828fd7e55d3428299
pnpm run build >/dev/null 2>&1; echo "OBS build $?"; pnpm run test:size > /tmp/o.txt 2>&1; echo "OBS size exit $?"; grep -v "^✔" /tmp/o.txt | tail -50 | sed 's/^/OBS /'; exit 0

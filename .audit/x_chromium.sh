pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
pnpm test:browser --browser chromium --case judge18:W_TRACE 2>&1 | grep -v console.error
for c in head fix2 base; do git checkout -q HEAD -- packages; [ $c = fix2 ] && git apply .audit/fix2.diff; [ $c = base ] && { rm -rf packages/{core,layout,gesture,binding,react,solid,svelte,vue}/src; git checkout -q da5f736b -- packages/{core,layout,gesture,binding,react,solid,svelte,vue}/src; }; echo "OBS ===== $c"; pnpm test:browser --browser chromium --case judge17:E_LOST 2>&1 | grep -v console.error; done; exit 0

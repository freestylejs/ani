pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
for c in local 4b384c46 da5f736b; do
[ $c = local ] || { rm -rf packages/{core,layout,gesture,binding,react,solid,svelte,vue}/src; git checkout -q $c -- packages/{core,layout,gesture,binding,react,solid,svelte,vue}/src 2>&1; }
for k in judge17:B_SET judge17:E_ENDS judge17:C_COST judge16:U_LOAD; do
echo "OBS ===== $c $k"
pnpm test:browser --browser chromium --case $k 2>&1 | grep -v console.error
done
done
exit 0

pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
set -f; for k in judge17:E_PAUSED judge7:R_POPS judge16:U_LOAD; do
echo "OBS ===== head $k"
pnpm test:browser --browser chromium --case "$k" 2>&1 | grep -v console.error
done; set +f
rm -rf packages/{core,layout,gesture,binding,react,solid,svelte,vue}/src; git checkout -q da5f736b -- packages/{core,layout,gesture,binding,react,solid,svelte,vue}/src 2>&1
set -f; for k in judge17:E_PAUSED judge16:U_CACHE judge16:U_LOAD judge17:S_MODEL; do
echo "OBS ===== base $k"
pnpm test:browser --browser chromium --case "$k" 2>&1 | grep -v console.error
done; set +f
exit 0

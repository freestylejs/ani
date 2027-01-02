pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
rm -rf packages/{core,layout,gesture,binding,react,solid,svelte,vue}/src; git checkout -q da5f736b -- packages/{core,layout,gesture,binding,react,solid,svelte,vue}/src 2>&1
for k in judge18:L_CLEAN judge18:L_CLEAN2 judge18:L_CLEAN3 judge17:E_MODEL3; do
echo "OBS ===== $k"
pnpm test:browser --browser chromium --case $k 2>&1 | grep -v console.error
done
exit 0

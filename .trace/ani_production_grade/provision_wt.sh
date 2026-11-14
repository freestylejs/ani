#!/bin/zsh
# usage: provision_wt.sh <name> <branch> <base>
set -e
ROOT=/Users/june/Documents/project/freestylejs/ani
WT=/Users/june/Documents/project/freestylejs/ani-wt/$1
cd $ROOT
git worktree add -b $2 $WT $3
cd $WT
ln -s $ROOT/node_modules node_modules
for pkg in layout react web; do mkdir -p packages/$pkg/node_modules/@freestylejs; done
ln -s ../../../core packages/layout/node_modules/@freestylejs/ani-core
ln -s ../../../core packages/react/node_modules/@freestylejs/ani-core
ln -s ../../../layout packages/react/node_modules/@freestylejs/ani-layout
for p in core layout react; do ln -s ../../../$p packages/web/node_modules/@freestylejs/ani-$p; done
# the bindings build against core (the packed-artifact gate needs every dist)
for p in vue solid svelte codemod; do mkdir -p packages/$p/node_modules/@freestylejs; ln -s ../../../core packages/$p/node_modules/@freestylejs/ani-core; done
# the gesture package (4.A) exists from feat/ani-pg-p4a on
if [ -d packages/gesture ]; then
  ln -s ../../../gesture packages/react/node_modules/@freestylejs/ani-gesture
  ln -s ../../../gesture packages/web/node_modules/@freestylejs/ani-gesture
fi
for x in .bin @radix-ui @types postcss typescript undici-types; do ln -s $ROOT/packages/web/node_modules/$x packages/web/node_modules/$x; done
for p in core layout gesture react; do [ -d packages/$p ] || continue; (cd packages/$p && npx tsup >/dev/null 2>&1 && echo "built $p"); done

pnpm ts:typecheck 2>&1 | grep -E "error TS|: error|Tasks:|Failed" | grep -v "judge\|probe_wk\|kit_j" | head -40

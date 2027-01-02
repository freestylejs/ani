sed -i "s/^const MODULES = \[/const MODULES = [\n 'judge19',/" tests/browser/run.ts
python3 - <<'P'
p='packages/binding/src/presence_binding.ts';s=open(p).read()
a="        if (off < NEAR) return\n"
assert a in s
s=s.replace(a,"        ;((globalThis as any).LL ??= []).push([step, off.toFixed(2), x0.toFixed(1), y0.toFixed(1), x1.toFixed(1), y1.toFixed(1), left.toFixed(1), top.toFixed(1), width, height, sx, sy, dx, dy].join(' '))\n"+a)
open(p,'w').write(s)
p='tests/browser/cases/judge19.ts';s=open(p).read()
i=s.index('export async function P_RANDOM');h,t=s[:i],s[i:]
t=t.replace("for (let seed = 1; performance.now() - t0 < 40000 && seed < 3000; seed++) {","const notes = []\n    for (let seed = 1; performance.now() - t0 < 40000 && seed < 3000; seed++) {\n        globalThis.LL = []",1)
t=t.replace("        if (miss > 0.6) {","        if (miss > 0.6 && notes.length < 14) notes.push(`#${seed} ${kind} ${ids} -> ${next} outer ${outer} card ${JSON.stringify(card)} sizes ${JSON.stringify(size)} scroll ${sc} -> ${p.card.scrollTop},${p.card.scrollLeft} was ${JSON.stringify(was)} now ${JSON.stringify(now)}\\n      ${LL.join('\\n      ')}`)\n        if (miss > 0.6) {",1)
t=t.replace("    say(`runs ${runs}","    say(`${notes.join('\\n')}\\nruns ${runs}",1)
open(p,'w').write(h+t)
P
pnpm exec playwright install --with-deps webkit >/dev/null 2>&1
pnpm test:browser --browser webkit --case "judge19:P_RANDOM" 2>&1 | grep -v "console.error" | cut -c1-1500

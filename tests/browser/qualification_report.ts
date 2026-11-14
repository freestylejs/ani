// One command for the production proxy report (production-grade task 4.C):
//
//   pnpm build && pnpm qualification:proxies
//   node tests/browser/qualification_report.ts [--browsers chromium,webkit] [--rates native,120] [--out dir] [--src]
//
// It packs every package with `pnpm pack`, installs the tarballs into a temp
// consumer (the 3.D machinery), and runs `qualification:*` in the production
// build against that consumer, once per browser and refresh (native, and a
// simulated 120 Hz): 30 trials per bed and metric, p50/p95, tier label. Exit 1
// when a case fails or the evidence is not what it claims (samples, labels);
// never on a wall-clock value (G4).
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
    makeConsumer,
    PACKAGES,
    packAll,
    tempDir,
} from '../release/artifacts/lib.ts'
import {
    parseRun,
    type Report,
    type Run,
    renderMarkdown,
    validate,
} from './qualification_report_lib.ts'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))

function option(name: string, fallback: string): string {
    const i = process.argv.indexOf(name)
    return i >= 0 && process.argv[i + 1]
        ? (process.argv[i + 1] as string)
        : fallback
}

const browsers = option('--browsers', 'chromium,webkit').split(',')
const rates = option('--rates', 'native,120')
    .split(',')
    .map((r) => (r === 'native' ? 'native' : Number(r)) as 'native' | number)
const out = option('--out', join(ROOT, 'bench/qualification/results'))
const useSource = process.argv.includes('--src')

const env = { ...process.env }
if (!useSource) {
    for (const pkg of PACKAGES) {
        for (const entry of pkg.entries) {
            const probe = spawnSync('test', [
                '-f',
                join(ROOT, 'packages', pkg.dir, 'dist', `${entry.stem}.js`),
            ])
            if (probe.status !== 0)
                throw new Error(
                    `packages/${pkg.dir}/dist is not built: run pnpm build`
                )
        }
    }
    process.stderr.write('packing and installing the tarballs...\n')
    env.ANI_PACKED_CONSUMER = makeConsumer(packAll(tempDir('packs')))
}

const runs: Run[] = []
for (const browser of browsers) {
    for (const rate of rates) {
        const args = [
            'tests/browser/run.ts',
            '--browser',
            browser,
            '--build',
            'production',
            '--case',
            'qualification:*',
            ...(rate === 'native' ? [] : ['--frame-rate', String(rate)]),
        ]
        process.stderr.write(
            `running ${browser}, ${rate === 'native' ? 'native' : `simulated ${rate} Hz`}...\n`
        )
        const result = spawnSync(process.execPath, args, {
            cwd: ROOT,
            env,
            encoding: 'utf8',
            maxBuffer: 64 * 1024 * 1024,
        })
        runs.push(parseRun(result.stdout ?? '', browser, rate))
        if (result.status !== 0)
            process.stderr.write(`${result.stdout}\n${result.stderr}\n`)
    }
}

const report: Report = {
    command: `node tests/browser/qualification_report.ts --browsers ${browsers.join(',')} --rates ${rates.join(',')}${useSource ? ' --src' : ''}`,
    generated: new Date().toISOString(),
    runs,
}
const problems = runs.flatMap((run) => validate(run))
const markdown = renderMarkdown(report)
mkdirSync(out, { recursive: true })
const stamp = report.generated.replace(/[:.]/g, '-')
writeFileSync(
    join(out, `qualification-${stamp}.json`),
    `${JSON.stringify(report, null, 2)}\n`
)
writeFileSync(join(out, `qualification-${stamp}.md`), markdown)
writeFileSync(join(out, 'latest.md'), markdown)
process.stdout.write(markdown)
process.stdout.write(
    `report: ${relative(ROOT, join(out, `qualification-${stamp}.md`))}\n`
)
if (problems.length > 0) {
    process.stderr.write(`evidence problems:\n${problems.join('\n')}\n`)
    process.exit(1)
}

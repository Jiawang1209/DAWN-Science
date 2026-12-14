// npm run test:science [-- --unit|--full]. Keep reports outside the user's profile.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const mode = process.argv[2] ?? '--desktop'
if (!['--unit', '--desktop', '--full'].includes(mode)) throw Error('Expected --unit, --desktop or --full')
const root = mkdtempSync(join(tmpdir(), 'dawn-regression-'))
console.log('Regression reports', root)
const home = join(root, 'home')
const kernels = join(home, 'Library/Jupyter/kernels')
function interpreter(configured, candidates) {
  if (configured) return resolve(configured)
  return resolve(candidates.find(path => existsSync(path)) ?? candidates[0])
}
const windows = process.platform === 'win32'
const python = interpreter(process.env.DAWN_E2E_PYTHON, [windows ? '.venv-kernel/Scripts/python.exe' : '.venv-kernel/bin/python'])
const r = interpreter(process.env.DAWN_E2E_R, windows ? (process.env.PATH ?? '').split(';').map(dir=>join(dir,'R.exe'))
  : ['/usr/local/bin/R','/usr/bin/R','/opt/homebrew/bin/R'])
const env = { ...process.env, HOME: home, USERPROFILE: home, DAWN_CONFIG: join(root,'config.yaml'),
  DAWN_DB: join(root,'db'), DAWN_SCRATCH_ROOT: join(root,'scratch'), DAWN_DOWNLOADS: join(root,'downloads'),
  DAWN_JUPYTER_ROOTS: kernels, DAWN_E2E_PYTHON: python,
  DAWN_E2E_R: r }
mkdirSync(kernels, { recursive: true })
if (mode !== '--unit') {
  for (const [name, language, argv] of [
    ['dawn-spike','python',[env.DAWN_E2E_PYTHON,'-m','ipykernel_launcher','-f','{connection_file}']],
    ['ir','R',[env.DAWN_E2E_R,'--slave','-e','IRkernel::main()','--args','{connection_file}']],
  ]) {
    if (!existsSync(argv[0])) throw Error('Missing interpreter ' + argv[0])
    mkdirSync(join(kernels,name))
    writeFileSync(join(kernels,name,'kernel.json'), JSON.stringify({argv, language, display_name: name}))
  }
}
const steps = []
function step(name, args, validate) {
  const start = Date.now()
  const record = {name, passed:false}
  steps.push(record)
  try {
    const child = spawnSync(process.execPath,args,{env,stdio:'inherit'})
    if (child.error) throw child.error
    validate?.(record)
    if (child.status !== 0) throw Error(name + ' failed ' + (child.signal ?? child.status))
    record.passed = true
  } finally {
    record.ms = Date.now() - start
    writeFileSync(join(root,'steps.json'), JSON.stringify({mode, steps},null,2))
  }
}
step('types',[process.env.npm_execpath,'run','typecheck'])
const focused = ['tests/tool-output.test.ts','tests/ui/notebook-cells','tests/tools/run-code.test.ts','tests/ui/composer-layout',
  'tests/ui/right-dock','tests/ui/dock-tabs','tests/ui/shortcut-panel','tests/ui/files-navigation',
  'tests/policy/', 'tests/ui/code-', 'tests/ui/variables-panel', 'tests/ui/design-contract', 'tests/ui/i18n',
  'tests/ui/analysis-delivery', 'tests/ui/kernel-plot', 'tests/protocol/ui-boundary', 'tests/protocol/operations.test.ts',
  'tests/protocol/events.test.ts', 'tests/protocol/file-browser.test.ts', 'tests/files/code-document', 'tests/remote/code-document']
const unit = join(root,'unit.json')
step('unit',['node_modules/vitest/vitest.mjs','run','--maxWorkers=4','--reporter=json','--outputFile='+unit,
  ...(mode === '--full' ? [] : focused)], record => {
  const report = JSON.parse(readFileSync(unit,'utf8'))
  Object.assign(record,{tests: report.numPassedTests, skipped: report.numPendingTests, failed: report.numFailedTests})
  console.log(record.tests, 'passed,', record.skipped, 'skipped,', record.failed, 'failed')
  for (const file of report.testResults.filter(r => r.status === 'failed')) {
    console.error(file.name, file.assertionResults.filter(t => t.status === 'failed').map(t => t.title))
  }
  const skipped = report.testResults.flatMap(file => file.assertionResults
    .filter(test => test.status === 'skipped' || test.status === 'pending')
    .map(test => ({file:file.name.replaceAll('\\','/').split('/tests/').at(-1),title:test.title})))
  record.skippedCases = skipped
  // The real formatters are optional binaries. Keep this skip visible and gate all other focused cases.
  const optional = skipped.filter(test => test.file === 'files/code-document.test.ts' &&
    test.title === 'formats stdin with real Ruff and styler' && env.DAWN_TEST_FORMATTERS !== '1')
  if (!record.tests || (mode !== '--full' && record.skipped !== optional.length))
    throw Error('Missing focused unit coverage')
})
if (mode !== '--unit') {
  step('build',[process.env.npm_execpath,'run','build'])
  const checks = ['exports a research','compares matching','prepares independent','numerical warnings','only replays','generates, runs','executes just',
    'inventory, paging','auto repair and navigation']
  function desktop(name, files, grep, count) {
    const result = join(root,name+'.json')
    env.PLAYWRIGHT_JSON_OUTPUT_FILE = result
    step(name,['node_modules/@playwright/test/cli.js','test','--workers=1','--trace=off','--reporter=list,json',
      '--output='+join(root,name), ...files, ...(grep ? ['-g',grep] : [])], record => {
      const { stats } = JSON.parse(readFileSync(result,'utf8'))
      Object.assign(record,stats)
      if (stats.skipped || stats.flaky || stats.unexpected || stats.expected < count) throw Error(name+' incomplete')
    })
  }
  desktop('chat',['e2e/chat-science.spec.ts'],'',17)
  desktop('status',['e2e/app-statusbar.spec.ts','e2e/turn-usage.spec.ts'],'',4)
  desktop('workspace',['e2e/code-studio.spec.ts'],'IDE dock|editor dividers|two editable panes|keeps grouped tools|experiment snapshot persists',6)
  desktop('references',['e2e/code-editor-ai.spec.ts'],'selection references|shows out-of-selection',2)
  desktop('plots',['e2e/code-studio.spec.ts'],'separates questions from edits|plain chat can recolor',5)
  desktop('workflow',['e2e/code-studio.spec.ts'],checks.join('|'),checks.length*2)
  env.DAWN_STABILITY_MINUTES ||= '0'
  desktop('stability',['-c','playwright.perf.config.ts','e2e/workbench-stability.perf.ts'],'',1)
}
console.log(steps)

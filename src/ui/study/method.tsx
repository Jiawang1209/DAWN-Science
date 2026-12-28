import './method.css'
import type { StudyAsk } from './types.js'
import { parameterSource, type ProcedureSelection } from './procedure.js'
import { ecologyModes, ecologyPackages, isEcology, defaultsFromSource } from './method-ecology.js'
import { EcologyForm, ecologicalName, ecologicalSummary } from './method-adapt.js'
import { figureRecipe, figureScript, figureSummary, figurePackages, figurePairs } from './figure-recipe.js'
import { FigureRecipeForm } from './figure-recipe-form.js'
import { useState } from 'react'
import type { StudyDataset, LiteratureReference, LiteratureTarget } from '../../protocol/literature-window.js'
import { 关闭图标 } from '../icons.js'
import { Button } from '../primitives.js'
import { Modal, goLabel, message, x } from './common.js'
import {
  draftScript,
  methodConflict,
  suggestPairs,
  suggestColumn,
  unitStatus,
  type MethodPair,
  type DraftLanguage,
  type DraftMode,
} from './method-model.js'
import {
  advancedModes,
  defaultSettings,
  isAdvanced,
  preset,
  presetName,
  presetPackages,
  type MethodSettings,
} from './method-presets.js'
export { AnalysisEvidence } from './analysis-evidence.js'
export type Transfer = {
  reference: LiteratureReference
  target: LiteratureTarget | null
  plan?: 'method' | 'figure'
  procedure?: ProcedureSelection
}

export function AnalysisTransfer(props: Parameters<typeof TransferForm>[0]) {
  // Column names and draft code never follow a change of project or script.
  return <TransferForm key={props.target?.id} {...props} />
}

const emptyRoles = (): MethodPair[] => Array.from({ length: 3 }, () => ({ variable: '', column: '' }))

function TransferForm({
  pending,
  ask,
  target,
  stage,
  confirm,
}: {
  pending: Transfer
  ask?: StudyAsk
  target: LiteratureTarget | null
  stage: (item: Transfer | undefined) => void
  confirm: (target: LiteratureTarget, reference: LiteratureReference) => Promise<void>
}) {
  const [sending, start] = useState(false)
  const [plan, choose] = useState<'quote' | 'method' | 'figure'>(pending.plan ?? 'quote')
  const [fields, fill] = useState<string[]>([])
  const source = pending.reference
  const procedure = pending.procedure
  const [recipe, draw] = useState(() => figureRecipe(source))
  const settingsFor = (m: DraftMode) => defaultsFromSource(procedure?.algorithm === m ? parameterSource(procedure) : '')
  const [eco, tune] = useState(() => settingsFor(procedure?.algorithm ?? 'audit'))
  const [ecoPairs, pick] = useState<MethodPair[]>([])
  const [dataset, profile] = useState<StudyDataset>()
  const [basicPairs, map] = useState<MethodPair[]>([])
  const [rolePairs, assign] = useState<MethodPair[]>(emptyRoles)
  const [settings, configure] = useState<MethodSettings>(defaultSettings)
  const [mode, setMode] = useState<DraftMode>(procedure?.algorithm ?? 'audit')
  const [language, setLanguage] = useState<DraftLanguage>('Python')
  const [include, attach] = useState(false)
  const [reading, read] = useState(false)
  const [status, report] = useState('')
  const current = target && pending.target?.id === target.id
  const [destination, direct] = useState<'cli' | 'project'>('project')
  const figure = plan === 'figure'
  const model = !figure && isAdvanced(mode) ? preset(mode, settings, x) : undefined
  const many = mode === 'diversity' || mode === 'forest' || mode === 'custom'
  const pairs = figure ? figurePairs(recipe) : model ? rolePairs : many ? ecoPairs : basicPairs
  const raw =
    dataset &&
    (figure
      ? figureScript(dataset, recipe, language, source, destination)
      : draftScript(dataset, pairs, mode, language, destination, settings, eco))
  const summary = figure ? figureSummary(recipe) : isEcology(mode) ? ecologicalSummary(mode, eco) : model?.name || mode
  const origin = [
    source.title.slice(0, 320),
    procedure ? Array.from(new Set(procedure.evidence.map((e) => goLabel(e.page)))).join(', ') : goLabel(source.page),
    summary,
  ]
    .join(' · ')
    .replace(/[\x00-\x1f\x7f\u2028\u2029]/g, ' ')
  // Keep untrusted comments below Python encoding declarations.
  const code =
    raw && (pending.plan || isEcology(mode)) && !figure
      ? '# DAWN Science\n# Project adaptation. Review settings against the source.\n# ' + origin + '\n' + raw
      : raw
  const draft = code && code.length <= 16000 ? code : ''
  const resetCustom = () => {
    attach(false)
    tune((v) => ({ ...v, custom: '' }))
    report('')
  }
  const packages = [
    ...(language === 'Python'
      ? [
          'pandas',
          ...(dataset?.sheet ? ['openpyxl'] : []),
          ...(mode === 'plot' ? ['matplotlib'] : mode === 'linear' ? ['numpy'] : []),
        ]
      : ['digest', ...(dataset?.sheet ? ['readxl'] : [])]),
    ...(figure
      ? figurePackages(language)
      : isEcology(mode)
        ? ecologyPackages(mode, language)
        : isAdvanced(mode)
          ? presetPackages(mode, language)
          : []),
  ]
  const conflict = !figure && methodConflict(mode, pairs, settings)
  async function chooseFile() {
    if (!current || !window.literature || target.remote || reading) return
    read(true)
    report('')
    try {
      const data = await window.literature.columns(target)
      if (!data) return
      profile(data)
      draw(figureRecipe(source))
      tune(settingsFor(mode))
      pick([])
      assign(emptyRoles())
      attach(false)
      const proposed = suggestPairs([fields[0], source.text].filter(Boolean).join(' '), data.columns)
      map(
        mode === 'correlation' || mode === 'anova'
          ? emptyRoles().slice(0, 2)
          : proposed.length
            ? proposed
            : [{ variable: '', column: '' }],
      )
    } catch (error) {
      report(message(error))
    } finally {
      read(false)
    }
  }
  const change = (next: MethodPair[]) => {
    if (model) assign(next)
    else map(next)
    attach(false)
    report('')
  }
  const lines = dataset
    ? [
        x('项目数据概览', 'Project data') + ' · ' + [dataset.name, dataset.sheet].filter(Boolean).join(' / '),
        'SHA-256 · ' + dataset.fingerprint,
        x('类型及缺失基于前', 'Inferred from first') +
          ' ' +
          dataset.rowsRead +
          ' / ' +
          dataset.totalRows +
          x(' 行', ' rows'),
        ...(figure || isEcology(mode) ? [x('本项目方案', 'Project adaptation') + ' · ' + summary] : []),
        ...(procedure && !figure
          ? [
              x('原文参数线索', 'Parameter cues') + ' · ' + (procedure.parameters.join(' / ').slice(0, 480) || '—'),
              ...procedure.checks,
            ]
          : []),
        ...(model ? [model.name + ' · ' + model.equation, model.check] : []),
        ...pairs.map(({ variable, column }, index) => {
          const match = dataset.columns.find((c) => c.name === column)
          return (
            (model ? model.roles[index] + ' · ' : '') +
            (variable || '—') +
            ' → ' +
            (match
              ? match.name +
                ' · ' +
                match.inferred +
                ' · ' +
                x('缺失', 'missing') +
                ' ' +
                match.missing +
                '/' +
                dataset.rowsRead +
                ' · ' +
                units(variable, column)
              : x('尚未对应', 'Unmapped'))
          )
        }),
        x(
          '核验单位、完整观测数、独立性及重复测量结构后再决定是否建模。',
          'Verify units, complete cases, independence and repeated measures before modelling.',
        ),
        ...(include && draft
          ? [language + ' · ' + x('待核验草稿', 'Draft for review'), '```' + language.toLowerCase(), draft, '```']
          : []),
      ]
    : []
  const columns = [
    x('论文中的变量、处理与对照', 'Variables, treatment and control'),
    x('项目中对应的数据列', 'Matching columns in this project'),
    x('单位、样本与重复测量', 'Units, sampling and repeated measurements'),
    x('缺失值与筛选规则', 'Missing data and inclusion rules'),
    plan === 'figure'
      ? x('坐标、分组与误差定义', 'Axes, groups and error bars')
      : x('模型、参数与验证方式', 'Model, parameters and validation'),
    x('本项目与原研究的差异', 'Differences from the published design'),
  ]
  const method = plan !== 'quote'
  const text = !method
    ? source.text
    : [
        x('文献依据', 'Source'),
        source.text,
        '',
        plan === 'method'
          ? x('拟采用的方法（待核实）', 'Proposed method, pending verification')
          : x('参考图形设计（非复现结果）', 'Figure reference, not a reproduction'),
        ...columns.map((label, i) => label + ' · ' + (fields[i]?.trim() || x('尚未核对', 'Not verified'))),
        ...lines,
      ].join('\n')
  const canReview = source.kind === 'pin' && current && !target?.remote && target?.canReviewScript
  const reviewMode = figure || (!method && source.image) ? 'figure' : 'method'
  const disabled = !current || sending || reading || text.length > 20000 || !text.trim()
  async function submit(review = false) {
    if (disabled || !target || !window.literature || (review && !canReview)) return
    start(true)
    try {
      await confirm(target, {
        ...source,
        text,
        ...(review ? { reviewScript: reviewMode } : {}),
        ...(method && include && draft && destination === 'project'
          ? { draft: { language, code: draft } }
          : {}),
      })
    } finally {
      start(false)
    }
  }
  return (
    <Modal
      title={source.kind === 'pin' ? x('在 IDE 旁看', 'Pin by IDE') : x('带入分析', 'Use in analysis')}
      close={() => stage(undefined)}
    >
      <h3>
        {source.title} · {goLabel(source.page)}
      </h3>
      {source.image && <img src={source.image} alt="" />}
      {pending.plan ? (
        <details>
          <summary>
            {x('核对原文', 'Review excerpts')} · {procedure?.evidence.length ?? 1}
          </summary>
          <pre>{source.text}</pre>
        </details>
      ) : (
        <pre>{source.text}</pre>
      )}
      {procedure && plan === 'method' && (
        <section className="study-method-assumptions">
          <strong>{x('原文线索 · 请与项目设置对照', 'Check source cues against project settings')}</strong>
          {(
            [
              [x('变量', 'Variables'), procedure.variables],
              [x('参数', 'Parameters'), procedure.parameters],
              [x('抽样', 'Sampling'), procedure.samplingUnits],
            ] as const
          ).map(([name, v]) =>
            v.length ? (
              <small key={name}>
                {name} · {v.join(' / ').slice(0, 360)}
              </small>
            ) : null,
          )}
          {procedure.checks.map((c) => (
            <small key={c}>{c}</small>
          ))}
        </section>
      )}
      <label>
        {x('作为', 'Use as')}
        <select
          className="control"
          value={plan}
          onChange={(e) => {
            choose(e.target.value as typeof plan)
            resetCustom()
          }}
        >
          <option value="quote">{x('原文参考', 'Reference')}</option>
          <option value="method">{x('方法与数据列对应表', 'Method and variable mapping')}</option>
          <option value="figure">{x('图表参考方案', 'Figure design')}</option>
        </select>
      </label>
      {method && (
        <details open={!pending.plan && !figure}>
          <summary>{x('核对项目差异与单位', 'Check differences and units')}</summary>
          <div className="study-mapping">
            {columns.map((label, i) => (
              <label key={i}>
                {label}
                <input
                  className="control"
                  value={fields[i] ?? ''}
                  maxLength={1000}
                  placeholder={x('尚未核对', 'Not verified')}
                  onChange={(e) => {
                    const next = fields.slice()
                    next[i] = e.target.value
                    fill(next)
                    attach(false)
                  }}
                />
              </label>
            ))}
          </div>
        </details>
      )}
      {method && (
        <section className="study-method">
          <div className="study-actions">
            <Button
              variant="outline"
              disabled={!current || !!target?.remote || reading}
              onClick={() => void chooseFile()}
            >
              {reading ? x('读取中…', 'Reading…') : x('选择项目数据', 'Choose project data')}
            </Button>
            <small>
              {target?.remote
                ? x('远程会话仅支持手动填写。', 'Remote sessions support manual mapping only.')
                : x(
                    '仅取本地项目 CSV、TSV 或 XLSX 首表的列名、类型、缺失数和文件指纹。',
                    'Local CSV, TSV or first XLSX sheet. Headers, types, missing counts and file fingerprint only.',
                  )}
            </small>
          </div>
          {dataset && (
            <>
              <strong>{[dataset.name, dataset.sheet].filter(Boolean).join(' · ')}</strong>
              <small>
                {x('根据前', 'Based on the first')} {dataset.rowsRead} / {dataset.totalRows}{' '}
                {x(
                  '行推断。空白、NA、N/A、NaN、null、NULL、None 计为缺失。',
                  'rows. Empty cells, NA, N/A, NaN, null, NULL and None count as missing.',
                )}
              </small>
              <details>
                <summary>
                  {x('查看所有数据列', 'All columns')} · {dataset.columns.length}
                </summary>
                <div className="study-field-list">
                  {dataset.columns.map((c) => (
                    <div key={c.name}>
                      {c.name} · {c.inferred} · {x('缺失', 'Missing')} {c.missing}/{dataset.rowsRead}
                    </div>
                  ))}
                </div>
              </details>
              <div className="study-actions study-method-options">
                <select
                  className="control"
                  hidden={figure}
                  aria-label={x('分析草稿类型', 'Draft type')}
                  value={mode}
                  onChange={(e) => {
                    const next = e.target.value as DraftMode
                    setMode(next)
                    tune(settingsFor(next))
                    pick([])
                    if (next === 'anova' || next === 'correlation') map(emptyRoles().slice(0, 2))
                    assign(emptyRoles())
                    configure(defaultSettings)
                    attach(false)
                    report('')
                  }}
                >
                  <option value="audit">{x('描述统计与缺失核对', 'Summary and missing values')}</option>
                  <option value="group">{x('分组统计', 'Group summaries')}</option>
                  <option value="linear">{x('探索性线性回归', 'Exploratory linear regression')}</option>
                  <option value="plot">{x('散点图', 'Scatter plot')}</option>
                  <optgroup label={x('论文方法', 'Methods from papers')}>
                    {ecologyModes.map((m) => (
                      <option key={m} value={m}>
                        {ecologicalName(m)}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label={x('高级分析', 'Advanced analyses')}>
                    {advancedModes.map((m) => (
                      <option key={m} value={m}>
                        {presetName(m, x)}
                      </option>
                    ))}
                  </optgroup>
                </select>
                <select
                  className="control"
                  aria-label={x('分析语言', 'Draft language')}
                  value={language}
                  onChange={(e) => {
                    setLanguage(e.target.value as DraftLanguage)
                    resetCustom()
                    report('')
                  }}
                >
                  <option>Python</option>
                  <option>R</option>
                </select>
              </div>
              {figure ? (
                <FigureRecipeForm
                  source={source}
                  data={dataset}
                  value={recipe}
                  onChange={(v) => {
                    draw(v)
                    attach(false)
                    report('')
                  }}
                />
              ) : isEcology(mode) ? (
                <EcologyForm
                  key={dataset.fingerprint + mode}
                  mode={mode}
                  data={dataset}
                  language={language}
                  source={source.text}
                  pairs={pairs}
                  settings={eco}
                  ask={ask}
                  change={(p, s) => {
                    if (many) pick(p)
                    else map(p)
                    tune(s)
                    attach(false)
                    report('')
                  }}
                />
              ) : null}
              {!figure && !many && (
                <>
                  {model && (
                    <div className="study-method-assumptions">
                      <strong>{model.equation}</strong>
                      <small>{model.check}</small>
                      {mode === 'meta' && (
                        <label>
                          {x('第二列输入', 'Second input')}
                          <select
                            className="control"
                            value={settings.precision}
                            onChange={(e) => {
                              configure({ ...settings, precision: e.target.value as MethodSettings['precision'] })
                              change(rolePairs.map((p, i) => (i === 1 ? { variable: '', column: '' } : p)))
                            }}
                          >
                            <option value="se">{x('标准误 SE', 'Standard error SE')}</option>
                            <option value="variance">{x('抽样方差 vi', 'Sampling variance vi')}</option>
                          </select>
                        </label>
                      )}
                      {mode === 'spatial' && (
                        <label>
                          {x('近邻数 k', 'Neighbors k')}
                          <select
                            className="control"
                            value={settings.neighbors}
                            onChange={(e) => {
                              configure({ ...settings, neighbors: Number(e.target.value) })
                              attach(false)
                              report('')
                            }}
                          >
                            {Array.from({ length: 12 }, (_, i) => (
                              <option value={i + 1} key={i}>
                                {i + 1}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <small>
                        {mode === 'meta'
                          ? x(
                              '运行时检查记录是否完整、编号是否唯一，以及标准误或方差是否大于零。',
                              'Study IDs, positive uncertainty measures and completeness are checked at runtime.',
                            )
                          : x(
                              '按角色逐项对应，运行时只分析三列均非缺失的记录。',
                              'Match by role. Only rows complete on all three columns are analyzed.',
                            )}
                      </small>
                    </div>
                  )}
                  <small>
                    {x(
                      '按原文、列名和单位提出建议，请逐项核对。重复或冲突的列须先校订，不自动换算。',
                      'Check suggestions against names and units. Resolve conflicts manually. No unit conversions.',
                    )}
                  </small>
                  {!!pairs.length && (
                    <div className="study-field study-field-heading">
                      <strong>{x('论文变量与单位', 'Paper variable and unit')}</strong>
                      <strong>{x('项目数据列', 'Project column')}</strong>
                    </div>
                  )}
                  {pairs.map(({ variable, column }, i) => {
                    const field = dataset.columns.find((c) => c.name === column)
                    const removeLabel =
                      (model ? x('清空对应 ', 'Clear mapping ') : x('移除对应 ', 'Remove mapping ')) + (i + 1)
                    return (
                      <div className="study-field" key={i}>
                        {model && <strong className="study-field-role">{model.roles[i]}</strong>}
                        {(mode === 'anova' || mode === 'correlation') && (
                          <strong className="study-field-role">
                            {i === 0
                              ? x('响应变量 Y', 'Response Y')
                              : mode === 'anova'
                                ? x('处理分组', 'Treatment group')
                                : x('配对变量 X', 'Paired variable X')}
                          </strong>
                        )}
                        <input
                          className="control"
                          aria-label={x('论文变量 ', 'Paper variable ') + (i + 1)}
                          maxLength={160}
                          placeholder={x('变量（单位）', 'Variable (unit)')}
                          value={variable}
                          onChange={(e) =>
                            change(
                              pairs.map((p, n) =>
                                i === n
                                  ? { variable: e.target.value, column: suggestColumn(e.target.value, dataset.columns) }
                                  : p,
                              ),
                            )
                          }
                        />
                        <select
                          className="control"
                          aria-label={x('数据列 ', 'Data column ') + (i + 1)}
                          value={column}
                          onChange={(e) =>
                            change(
                              pairs.map((p, n) =>
                                i === n
                                  ? {
                                      variable:
                                        variable ||
                                        ((model || mode === 'correlation' || mode === 'anova') && e.target.value
                                          ? (basicPairs.find((b) => b.column === e.target.value)?.variable ??
                                            (mode === 'correlation' || mode === 'anova'
                                              ? i === 0
                                                ? 'Y'
                                                : mode === 'anova'
                                                  ? x('分组', 'Group')
                                                  : 'X'
                                              : ''))
                                          : ''),
                                      column: e.target.value,
                                    }
                                  : p,
                              ),
                            )
                          }
                        >
                          <option value="">{x('手动选择数据列', 'Choose a column')}</option>
                          {dataset.columns.map((c) => (
                            <option key={c.name} value={c.name}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <Button
                          variant="ghost"
                          size="icon"
                          data-tooltip={removeLabel}
                          aria-label={removeLabel}
                          onClick={() =>
                            change(
                              model || mode === 'correlation' || mode === 'anova'
                                ? pairs.map((p, n) => (i === n ? { variable: '', column: '' } : p))
                                : pairs.filter((_, n) => i !== n),
                            )
                          }
                        >
                          <关闭图标 />
                        </Button>
                        {field && (
                          <small>
                            {field.inferred} · {x('缺失', 'Missing')} {field.missing}/{dataset.rowsRead} ·{' '}
                            {units(variable, column)}
                          </small>
                        )}
                      </div>
                    )
                  })}
                  {!model && mode !== 'anova' && mode !== 'correlation' && (
                    <div className="study-actions">
                      <Button
                        size="sm"
                        disabled={pairs.length >= 30}
                        onClick={() => change([...pairs, { variable: '', column: '' }])}
                      >
                        {x('添加变量', 'Add variable')}
                      </Button>
                    </div>
                  )}
                  {!model && mode !== 'audit' && (
                    <small>
                      {x(
                        '仅使用前两行对应关系。第一列为响应变量，第二列为分组或解释变量。只分析成对完整记录。',
                        'Uses the first two mappings as response and group or predictor, with complete pairs only.',
                      )}
                    </small>
                  )}
                </>
              )}
              <div className="study-actions">
                <select
                  className="control"
                  aria-label={x('运行方式', 'Execution context')}
                  value={destination}
                  onChange={(e) => {
                    direct(e.target.value as 'cli' | 'project')
                    attach(false)
                  }}
                >
                  <option value="project">{x('DAWN 项目内运行', 'Run in DAWN project')}</option>
                  <option value="cli">{x('命令行传参', 'Command line argument')}</option>
                </select>
              </div>
              {draft ? (
                <>
                  <small>
                    {destination === 'project'
                      ? x(
                          '使用项目相对路径，先验证文件指纹。附上代码后可在主窗口另建脚本草稿。',
                          'Uses the project-relative path and verifies the file. Attach the script to open it as a new draft.',
                        )
                      : x(
                          '首个命令行参数为本地数据文件，先验证文件指纹。',
                          'Pass the reviewed local file as the first argument. The script verifies the fingerprint.',
                        )}{' '}
                    {x('所需包', 'Packages')} · {packages.join(', ')}
                  </small>
                  <pre className="study-draft">{draft}</pre>
                  <div className="study-actions">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void navigator.clipboard.writeText(draft).then(
                          () => report(x('已复制', 'Copied')),
                          (e) => report(message(e)),
                        )
                      }
                    >
                      {x('复制分析草稿', 'Copy draft')}
                    </Button>
                    <label className="study-check">
                      <input type="checkbox" checked={include} onChange={(e) => attach(e.target.checked)} />
                      {x('附上代码草稿', 'Include code draft')}
                    </label>
                  </div>
                </>
              ) : (
                <small>
                  {code && code.length > 16000
                    ? x('草稿超过 16000 字符，请减少列数或代码。', 'Reduce code or number of columns.')
                    : figure
                      ? x('请为图层选择不同的数据列并核对样式。', 'Map distinct columns and verify style.')
                      : many
                        ? x('请完整选择输入列并检查项目设置。', 'Select all inputs and check settings.')
                        : conflict === 'precision'
                          ? x(
                              '请检查第二列的含义、单位和输入方式。标准误、抽样方差与标准差不能混用。',
                              'Check the second input, units and uncertainty type. Do not interchange SE, sampling variance and SD.',
                            )
                          : conflict === 'coordinates'
                            ? x(
                                '请核实投影坐标。两个轴须使用相同长度单位，不能直接使用经纬度。',
                                'Check projected coordinates. Use the same linear units on both axes, never longitude and latitude.',
                              )
                            : x(
                                '请补齐变量和不重复的数据列，检查单位冲突。仍可仅带入核验计划。',
                                'Complete unique mappings and check unit conflicts. You may still stage the verification plan.',
                              )}
                </small>
              )}
              <details>
                <summary>{x('预览待接收内容', 'Preview handoff')}</summary>
                <pre>{text}</pre>
              </details>
            </>
          )}
          {status && <small role="status">{status}</small>}
        </section>
      )}
      <p>
        {source.kind === 'pin' && !target?.remote && (canReview
          ? x('可在主窗口预览脚本对照。', 'You can preview a script comparison in the main window. ')
          : x('如需改代码或图，请先在本机项目的 IDE 打开 R 或 Python 脚本。', 'To adapt code or plots, open an R or Python script in a local IDE session. '))}
        {x('添加参考不会发送问题、改写脚本或运行代码。', 'Adding a reference does not send a prompt, edit a script, or run code.')}
      </p>
      {text.length > 20000 && (
        <p role="alert">{x('请将材料缩减到 20000 字符以内。', 'Select at most 20,000 characters.')}</p>
      )}
      <div className="study-actions study-transfer-actions">
        <span>
          {target
            ? [target.project, target.title, target.remote ? x('远程会话', 'Remote session') : x('本机', 'Local')].join(' · ')
            : x('请在主窗口选择分析会话。', 'Select an analysis session in the main window.')}
        </span>
        <Button onClick={() => void window.literature?.returnToMain()}>{x('查看主窗口', 'View main window')}</Button>
        {canReview && (
          <Button variant="outline" disabled={disabled} onClick={() => void submit(true)}>
            {reviewMode === 'figure' ? x('参考文献改图', 'Adapt plot from paper') : x('参考文献改代码', 'Adapt code from paper')}
          </Button>
        )}
        {target && pending.target?.id !== target.id ? (
          <Button onClick={() => stage({ ...pending, target })}>{x('确认已变更的目标', 'Review new target')}</Button>
        ) : (
          <Button variant="primary" disabled={disabled} onClick={() => void submit()}>
            {x('添加文献参考', 'Stage reference')}
          </Button>
        )}
      </div>
    </Modal>
  )
}

function units(variable: string, column: string) {
  const state = unitStatus(variable, column)
  return state === 'match'
    ? x('单位一致', 'Same units')
    : state === 'conflict'
      ? x('单位冲突', 'Unit conflict')
      : x('单位待核实', 'Check units')
}

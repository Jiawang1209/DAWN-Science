import { useState } from 'react'
import type { LiteratureReference, LiteratureTarget } from '../../protocol/literature-window.js'
import { Button } from '../primitives.js'
import { Modal, goLabel, x } from './common.js'
export type Transfer = { reference: LiteratureReference; target: LiteratureTarget | null }

export function AnalysisTransfer({
  pending,
  target,
  stage,
  confirm,
}: {
  pending: Transfer
  target: LiteratureTarget | null
  stage: (item: Transfer | undefined) => void
  confirm: (target: LiteratureTarget, reference: LiteratureReference) => Promise<void>
}) {
  const [sending, start] = useState(false)
  const [plan, choose] = useState<'quote' | 'method' | 'figure'>('quote')
  const [fields, fill] = useState<string[]>([])
  const source = pending.reference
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
      ].join('\n')
  return (
    <Modal
      title={source.kind === 'pin' ? x('在 IDE 旁看', 'Pin by IDE') : x('带入分析', 'Use in analysis')}
      close={() => stage(undefined)}
    >
      <h3>
        {source.title} · {goLabel(source.page)}
      </h3>
      {source.image && <img src={source.image} alt="" />}
      <pre>{source.text}</pre>
      <label>
        {x('作为', 'Use as')}
        <select value={plan} onChange={(e) => choose(e.target.value as typeof plan)}>
          <option value="quote">{x('原文参考', 'Reference')}</option>
          <option value="method">{x('方法与数据列对应表', 'Method and variable mapping')}</option>
          <option value="figure">{x('图表参考方案', 'Figure design')}</option>
        </select>
      </label>
      {method && (
        <div className="study-mapping">
          {columns.map((label, i) => (
            <label key={i}>
              {label}
              <input
                value={fields[i] ?? ''}
                maxLength={1000}
                placeholder={x('尚未核对', 'Not verified')}
                onChange={(e) => {
                  const next = fields.slice()
                  next[i] = e.target.value
                  fill(next)
                }}
              />
            </label>
          ))}
        </div>
      )}
      <p>
        {target
          ? [target.project, target.title, target.remote ? x('远程会话', 'Remote session') : x('本机', 'Local')].join(
              ' · ',
            )
          : x('请在主窗口选择分析会话。', 'Select an analysis session in the main window.')}
      </p>
      <p>
        {x(
          '只添加待接收的文献参考。不会直接发送给模型、服务器或运行代码。',
          'Stages a reference only. No model request, remote transfer or code execution.',
        )}
      </p>
      {text.length > 20000 && (
        <p role="alert">{x('请将材料缩减到 20000 字符以内。', 'Select at most 20,000 characters.')}</p>
      )}
      <div className="study-actions">
        <Button onClick={() => void window.literature?.returnToMain()}>{x('查看主窗口', 'View main window')}</Button>
        {target && pending.target?.id !== target.id ? (
          <Button onClick={() => stage({ ...pending, target })}>{x('确认已变更的目标', 'Review new target')}</Button>
        ) : (
          <Button
            variant="primary"
            disabled={!target || sending || text.length > 20000 || !text.trim()}
            onClick={async () => {
              if (!target || !window.literature) return
              start(true)
              try {
                await confirm(target, { ...source, text })
              } finally {
                start(false)
              }
            }}
          >
            {x('添加文献参考', 'Stage reference')}
          </Button>
        )}
      </div>
    </Modal>
  )
}

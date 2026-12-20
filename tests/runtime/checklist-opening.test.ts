import { describe, expect, it } from 'vitest'
import { checklistOpening, offersMultipleSessions, requestsOneSession } from '../../src/runtime/checklist-opening.js'

describe('single-session clarification choices', () => {
  it('recognizes an explicit one-off event, without inferring it from quoted material or a series', () => {
    expect(requestsOneSession('请筹备一场社区科普讲座，然后整理主持稿')).toBe(true)
    expect(requestsOneSession('请安排 1 场交流会，再撰写邀请函')).toBe(true)
    expect(requestsOneSession('规划系列工作坊，每周组织一场交流会')).toBe(false)
    expect(requestsOneSession('先翻译“设计一堂示范课”，再润色')).toBe(false)
    expect(requestsOneSession('策划一场或两场讲座，最后比较优缺点')).toBe(false)
  })

  it('distinguishes a proposed run of sessions from activities within one session', () => {
    for (const name of ['3 场分享会', '两次 60 分钟', '4 次 × 90 分钟', '共 12 节课']) {
      expect(offersMultipleSessions(name)).toBe(true)
    }
    for (const name of ['1 次课', '90 分钟', '3 次练习', '2 次课堂练习', '2 组互动', '10–20 人线下']) {
      expect(offersMultipleSessions(name)).toBe(false)
    }
  })
})

describe('checklist scope from the user request', () => {
  it.each(['，', ', ', ' ', '。', '\n', '；'])('treats a request for the last line identically with separator %j', separator => {
    for (const goal of [false, true]) {
      const plain = checklistOpening('帮我看看 notes.txt 最后一行是什么？', goal)
      expect(plain).not.toBe('plan')
      expect(checklistOpening(`帮我看看 notes.txt${separator}最后一行是什么？`, goal)).toBe(plain)
    }
  })

  it.each([
    '看下这个目录，最后一个文件叫什么？',
    'notes.txt，最后一行是什么？',
    '请问最后修改时间是多少？',
    '帮我看看这个日志，最后的报错是什么？',
    '查看运行记录，最后是几点结束的？',
    '请读取 logs.txt，最后 20 行就好。',
    '看下表格，最后两列的列名是什么？',
    '查看记录，最后一次修改是什么时候？',
    '读取 notes.txt，最后修改时间是多少？',
    '给我一步一步解释一下这一行代码：`print(2 + 3)`。',
    '帮我逐步讲解这条公式。',
    '把这句话翻译成英文：先检查，再导出。',
    '请翻译以下内容: Clean the data, then export it.',
    '帮我解释这句话：先读取再写入是什么意思？',
  ])('does not plan for a position, an explanation or text being translated: %s', text => {
    for (const goal of [false, true]) expect(checklistOpening(text, goal)).not.toBe('plan')
  })

  it.each([
    '看一下文件，最后导出结果。',
    '看一下文件，最后一步导出结果。',
    '帮我看一下文件，最后一次性导出结果。',
    '看一下输入表，最后修改报告内容。',
    '请处理这份翻译稿，任务如下：先删空行，再核对，最后导出。',
    '核对输入，最后把结果发给我。',
    '先读取最后一行，再写入结果。',
    '读取最后一列，统计均值，最后保存报告。',
    '帮我逐步讲解这段代码，再运行测试。',
    '把文稿翻译成英文，再润色并核对术语。',
    '请翻译和校验这段话，最后保存文件：先检查，再导出。',
    '把这批材料逐项整理好，最后复核。',
    '一步一步做完整套分析',
  ])('retains an actual sequence in both modes: %s', text => {
    for (const goal of [false, true]) expect(checklistOpening(text, goal)).toBe('plan')
  })
})

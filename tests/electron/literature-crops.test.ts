import { describe, it, expect, vi } from 'vitest'
import { askLiterature } from '../../src/electron/literature-ai.js'
import { literatureCrops } from '../../src/electron/literature-safety.js'
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

describe('literature images', () => {
  it('validates the PNG payload and rejects paths, URLs and out-of-bounds sets', () => {
    expect(literatureCrops.parse([png, png])).toHaveLength(2)
    for (const v of [
      [],
      ['/tmp/file.png'],
      ['https://example.org'],
      ['data:image/png;base64,' + png],
      [png, png, png],
      ['abcd'.repeat(20)],
      { data: png },
    ]) {
      expect(literatureCrops.safeParse(v).success).toBe(false)
    }
  })
  it('keeps text-only questions and optional crops separate from empty and illustrated IDE reviews', async () => {
    const once = vi.fn(async (_target: unknown, _args: unknown) => ({ text: 'reply' }))
    const runtime = { 问一句: once } as unknown as Parameters<typeof askLiterature>[0]
    const model = { provider: 'local', model: 'demo' }
    const signal = new AbortController().signal
    const crop = { data: png, mimeType: 'image/png' }
    for (const media of [undefined, { paperCrops: [png] }, [], [crop]]) {
      await askLiterature(runtime, model, 'question', signal, media)
    }
    const requests = once.mock.calls.map((call) => call[1] as { images?: unknown[]; system: string })
    expect(requests.map((x) => x.images)).toEqual([undefined, [crop], undefined, [crop]])
    expect(requests.map((x) => x.system.includes('research reader'))).toEqual([true, true, false, false])
    expect(once.mock.calls.every(([m]) => JSON.stringify(m) === JSON.stringify(model))).toBe(true)
  })
})

# Compact Response Process Implementation Plan

> **For agentic workers:** Execute the following tasks in order, checking each item against its recorded test evidence.

**Goal:** Implement the approved compact disclosure and animate its brain icon while thinking or executing.

**Architecture:** Keep transcript grouping and chronological entries intact. Extend the process presentation with truthful tool timing and activity, reuse the existing disclosure state, and change the fallback preference to simple while honoring saved choices.

**Tech Stack:** TypeScript, React, nanostores, Vitest, Electron/Playwright.

### 1. Regression coverage

- [x] Update `tests/ui/response-process.test.tsx`: expect execution to animate with the body closed and open; manual expansion survives updates; stopped tools do not count as errors; summary contains no raw command; timing freezes after completion and missing endpoints stay unknown.
- [x] Update `tests/ui/work-steps.test.ts`: expect simple when no valid preference exists and preserve an explicit standard preference.
- [x] Add desktop terminal activity regression to `tests/cli/response-process.test.ts`.
- [x] Run `npx vitest run tests/ui/response-process.test.tsx tests/ui/work-steps.test.ts tests/cli/response-process.test.ts`; confirm the new behaviors fail on the baseline.

### 2. Presentation

- [x] In `src/ui/response-process.ts`, compute known tool duration from backend timestamps; exclude interruptions from failure count.
- [x] In `src/ui/response-process-view.tsx`, animate for thought OR running tool, show localized current action/count/tool time, preserve chronological details and expose failures in the closed summary. Tick only locally for running tools with a known start.
- [x] In `src/ui/styles.css`, make the complete disclosure header clickable, align icon/text with the identity, wrap long labels at narrow widths, and preserve reduced-motion behavior.
- [x] In `src/ui/state/work-steps.ts`, use simple only as the fallback. Update Settings wording and English translations for accurate live/completed descriptions.
- [x] In `src/cli/tui-transcript.ts`, mark the local brain decoration active for thinking OR executing.
- [x] Repeat the regression command; require all passing. Run `npm run typecheck` and `npm run build`.

### 3. Runtime verification and integration

- [x] Extend `e2e/unified-response-process.spec.ts` with a delayed real shell command: verify the default closed state, flowing circuit paths during thinking and execution, stopped animation after completion, manual disclosure, failure visibility and screenshots.
- [x] Run `npx playwright test e2e/unified-response-process.spec.ts` with disposable fixture roots. Inspect screenshots, including dark/narrow layout.
- [x] Run UI regression tests plus relevant CLI/transcript/state tests; investigate any changes in existing expectation contracts.
- [x] Record commands, outcomes, screenshots and remaining platform limitations in `docs/reviews/2026-12-09-compact-response-process-verification.md`.
- [ ] Review diff, commit feature branch, confirm clean local main, then `git merge --ff-only codex/process-folding-20261209`. Recheck branch, clean status, commit identity and targeted tests from main.

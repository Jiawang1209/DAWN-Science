# Home workspace modes implementation plan

> **For agentic workers:** Execute inline using the existing navigation and terminal lifecycle; user has approved this design and implementation in the current conversation.

**Goal:** Add first-class conversation/terminal homepage entries and a fourth Open workbench action.

**Architecture:** Reuse `$appPage`, `$view` and `$dockOpen` instead of persisting another mode. App owns entry and return routing; AppHome renders accessible controls. Existing terminal owner selection already follows project changes.

**Tech Stack:** React, nanostores, TypeScript, Vitest, existing isolated Electron acceptance fixtures.

## Task 1: Homepage entry controls

Files: `src/ui/app-home.tsx`, `src/ui/styles.css`, `src/ui/i18n/en.ts`, `tests/ui/app-home.test.tsx`.

- [x] Add failing component tests for default conversation pressed state, terminal entry, fourth workbench action, and unavailable actions.
- [x] Run `npx vitest run --project ui tests/ui/app-home.test.tsx` and confirm missing-control assertions fail.
- [x] Add `workspaceMode?: 'conversation' | 'terminal'`, `onEnterMode: (mode: 'conversation' | 'terminal') => void | Promise<void>`, `onEnterWorkbench: () => void` props. Render group labelled 工作模式 above four actions; translate all new strings and keep keyboard-visible pressed controls.
- [x] Use wrapping flex controls at narrow widths. Preserve all existing project/recent-session sections.

## Task 2: App navigation

Files: `src/ui/App.tsx`, `tests/ui/app-terminal-state.test.tsx`, `tests/ui/home-navigation-races.test.tsx`.

- [x] Add failing integration tests: entering workbench retains selected project/session without createTask; terminal entry opens without createTask and retains sidebar; project switch keeps full terminal and correct project identity; conversation/new chat entry exposes its composer after terminal use; late homepage navigation cannot override newer entry.
- [x] Run focused tests and confirm entry assertions fail before implementation.
- [x] Derive mode from dockOpen. Terminal entry sets conversation view, shows workbench and opens dock. Conversation entry routes through returnToTerminalConversation when needed; workbench entry calls showWorkbench only.
- [x] Explicit homepage chat/project/recent-session actions close terminal presentation so the intended conversation is visible, while preserving the existing remote detach and navigation revision guards.
- [x] Run existing home navigation, terminal return, lifecycle and new entry tests.

## Task 3: Verification and review

Files: `e2e/app-home.spec.ts`, `docs/reviews/2026-12-01-home-workspace-modes-verification.md`.

- [x] Update existing homepage acceptance from three to four action buttons. Add real Electron flow covering homepage terminal entry, shell command, sidebar/project switch, conversation return, workbench entry without new task, and narrow English dark layout screenshots.
- [x] Run `npm run typecheck`, `npm run build`, focused UI suites including i18n, and existing homepage/project-create/terminal navigation Electron suites.
- [x] Inspect actual screenshots, review final diff, run `git diff --check`, and check original main remains clean. Record counts and exact evidence boundaries. Keep feature branch for user review; no push, merge, release or installed-app replacement.

## Completion

Implemented in the approved feature branch. Final checks: 9 UI files / 80 passed; 5 Electron files / 28 passed; typecheck, build, independent review and diff checks passed. Evidence is linked in `docs/reviews/2026-12-01-home-workspace-modes-verification.md`.

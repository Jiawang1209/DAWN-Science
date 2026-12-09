# Compact response process

Approved in chat after comparing interactive demos on 2026-12-09.

The branded model identity stays above one process disclosure. Its entire header is clickable and keyboard operable. The header contains the existing brain icon, current activity, caret, tool-call count and measured tool duration when timestamps are available. Raw commands and thinking fragments remain in chronological order inside the disclosure; answers and interactive outputs remain outside it. Errors remain visible in the closed summary. Interrupted tools are reported as stopped, separately from failures.

The default work-step preference becomes simple (closed); an explicitly saved standard preference remains supported. Manual expansion survives thinking, tool, output and completion updates. Search continues to open the matching process. In simple mode an untouched completed process remains closed.

The existing circuit-flow animation runs during active thinking OR a running tool, including when closed. It stops on completion, interruption and failure once no live activity remains. Reduced-motion preferences remain honored. Apply the same activity rule to the desktop terminal's existing local brain decoration.

No model-generated progress claims are invented: use a localized tool action (for example running a command or reading a file). Tool time comes from backend timestamps, never from the moment the UI mounts. Unknown timings are omitted; the label explicitly says tool time rather than claiming full response wall time.

Validation: regression tests for preference defaults, manual state, chronological details, tool-only animation, stopped/error distinction and stable timing; isolated Electron conversation and terminal checks, including dark/narrow layout and actual CSS animation. Use disposable configuration/database/profile/workspace roots only. Merge into local main after checks; no push or installed-app replacement.

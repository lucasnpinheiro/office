# Changelog

## 0.28.49 (agent-office, one card per agent)

- Fix: each SendMessage that resumed an agent added another card for it, counted as one more agent (57 shown in a session with 42).
- Fix: `/office status` right after `/reload-plugins` answered from the saved copy; it now checks the engine's list first.

## 0.28.48 (agent-office, cancelled launches)

- Fix: an Agent call cancelled before it started (a message came first) left a card with no agent id, counted as running for the rest of the session. It now leaves the list after a minute.

## 0.28.47 (agent-office, ended agents dropped; mouse wheel)

- Change: an ended agent is removed from memory and counters when its card leaves the screen (30 s after the end, 2 min for a failure), unless a visible child hangs from it. Its tokens stay in the session total.
- Fix: an ended agent that left a background shell read `waiting` and was counted as running (96 shown, about 12 real).
- Fix: the mouse wheel. Measuring the pane reset the scroll range every 2 s, and a step was shorter than a card row, so nothing moved.
- Fix: keys, clicks and the wheel redraw at once instead of waiting for the animation's pace.

## 0.28.46 (agent-office, blank pane and frozen terminal; context use per session)

- Fix: with many agents the pane went blank and the terminal froze (engine at 100% CPU). Two causes: every tool call of every agent rewrote the whole shared agent list, and concurrent writes conflicted; and `strWidth` ran `Intl.Segmenter` on every string (~800 ms per map draw with 40 agents, asked 6 times a second). The list now lives in memory with a grouped save, draws are spaced by their own cost, and plain text skips the segmenter.
- Fix: a draw that fails or times out shows a message and retries, never a blank pane.
- Fix: agents resumed by a message, or missed by the hooks, are listed (`$.agent.list()`, at most every 3 s); lost stops are closed.
- Fix: plan limits (5h, week) never showed: the engine answers `rateLimits: [{ kind, percentUsed, resetsAt }]`.
- New: context use of each session (`ctx N%`), warning above 50%, critical above 75%, in the header, cards, tree, detail and status line. Display only.

## 0.28.45 (agent-office, main session card shows its tool)

- Fix: the Orquestrador card in the compact views showed `executando` only. `renderCompact` now receives `sessionTool` from the pane, so the main session tool in use and recent tools appear.

## 0.28.44 (agent-office, secrets glued to letters are masked)

- Fix: `hooks/mask.ts` masks known-prefix secrets wherever the prefix sits (glued to letters, `_` or digits). The lookbehind `(?<![A-Za-z0-9_])` is gone from the prefix rule, so `deploy_ghp_...`, `tokenghp_...`, `deploysk-...`, `CI_sk-...` and `xGITHUB_PAT_...` no longer leak. Key words, `Bearer`, `Authorization`, `api key` and `mysql -p` lost their lookbehind too (the key or flag is the anchor, a glued prefix is not a delimiter).
- Per-pattern body floors (real token length, or a length no common word reaches):
  - `sk-` (and `sk-ant-`) 20+ body chars `[A-Za-z0-9_-]`, and a digit or uppercase letter in the first 20 body chars (real keys are mixed case; kebab slugs are not). `risk-assessment-*`, `disk-usage-*`, `task-runner-*`, `ask-before-*`, `frisk-*` stay clear, with or without a path prefix. `deploy_sk-A1b2C3d4E5f6g7h8I9j0K1l2` still masks.
  - `sk_live_` / `rk_test_` 16+
  - `gh[pousr]_` 30+ (the spec example body is 34); a token wrapped onto the next line keeps 8+ on the first chunk
  - `github_pat_` 40+, case-insensitive (`xGITHUB_PAT_`)
  - `xox[a-z]-` 10+
  - `AKIA` exactly 16 `[0-9A-Z]` (`AKIAN` stays clear); a key cut across lines is masked when the continuation starts with 1+ `[0-9A-Z]` (`AKIAABCDEFGHJKLMN` + newline + `R5P`, with or without indent, backslash or CRLF)
  - `AIza` 16+
  - `npm_` 30+ (`npm_install_all` stays clear)
  - `eyJ` header 10-300 `[\w-]` then two dots, payload and signature unbounded (`eyJ short` stays clear). The header cap keeps `eyJ` repeats linear (`'eyJ'.repeat(33000)` masks in ~50 ms; main ~5 ms)
  - `Bearer` has no word boundary before it; the token after it is masked
- False-positive list (must pass intact, `hooks/mask.test.ts`): `risk-assessment`, `task-runner`, `disk-usage`, `ask-me-later`, `desk-check`, `mask-views`, `skeleton`, `bask_in_light`, `ghost_protocol`, `npm_install_all`, `AKIAN`, `eyJ short`, `eyJx.y`, `sk-learn.py`, `sk_learn`, `gho_`, `Dev: revisar migração`, `T-401 agora`, `task-runner-for-nightly-builds`, `risk-assessment-for-payments-module`, `disk-usage-report-weekly-2026`, `ask-before-deploying-to-production`, `risk-management-dashboard-v2`, `frisk-the-whole-codebase-now`, and the same slugs behind a path (`docs/…/README.md`, `src/…/index.ts`, `reports/….csv`).
- Wrapped tokens: every floored prefix (`sk-`, `sk_live_`, `gh*_`, `github_pat_`, `xox*-`, `AKIA`, `AIza`, `npm_`) also masks a first line chunk of 8+ chars when the next line continues the token (WRAP lookahead), at any cut column; the continuation counts 4+ chars, except AKIA (1+ uppercase or digit, so a 1-3 char tail is masked too). Body runs are capped at 200 chars so the scan stays linear (a 100k `sk-` run masks in tens of ms).
- Known limit (not masked, by design): an `eyJ` header longer than 300 chars stays unmasked (shortcut: header cap keeps the scan linear, raise it if real JWT headers ever exceed 300). Test-length tokens below the floor stay unmasked: `sk-` 8-19 body, `ghp_` / `npm_` 8-29, `github_pat_` 8-39, `AKIA` short, `eyJ` header 8-9. Real tokens are at or above the floor; the key-word rules (`token=`, `password:`) still cover a short value.
- Differential proof (reviewer harness, main vs this PR): real-length tokens (sk- 48, sk-ant- 95, ghp_ 36, github_pat_ 82, AKIA 16, npm_ 36, xoxb-, sk_live_, AIza 35, JWT) in 12 contexts including newline and backslash-newline wraps at 12 and 20 columns: 0 strings masked by main and not by this PR (278,880 strings, rerun after the review fixes). The 600-char JWT (header 100, payload 300, signature 190), 300-char `sk-proj-`, `github_pat_`, `sk-ant-`, AKIA, `ghp_`, `npm_` tokens stay fully masked.
- Intended change in the other direction: `sk-learn-pipeline-for-text` was masked by main and is clear here (kebab slug FP fix).
- Tests: `hooks/mask.test.ts` (16 glued cases, RED first, then GREEN); `hooks/mask-views.test.ts` glued token at the 80-col boundary for waterfall, tree and cards; `hooks/register-mask.test.ts` (new) renders the real Pane (terminal 80/120, desktop 80) with a glued secret in an agent name and checks the list and the detail header (`d.name`); `hooks/monitor.test.ts` checks the legacy `renderMonitor` frame (header, body, thumb name). The branch chip (`c.name.slice(0, 14)`) is UNVERIFIED headless: it needs a git worktree fixture; it reads the same masked name.
- Test fixture: `hooks/video-parity.test.ts` S-401 uses a 36-char `ghp_` body (the old 20-char body is below the new floor).
- `npm test`: 728 pass, 0 fail.

## 0.28.43 (agent-office, names masked in every view)

- Fix: agent names and task labels are masked in every view (tree, grouped, cards, map, waterfall, cost, tools, workflow, detail, app cards and app map). The choke point is `hooks/run-model.ts` `buildGraph`: the display name is `maskText(label)` there, so every view that reads `Node.name` or `RunNode.name` inherits it. The fallback in `hooks/compact.ts` workflow list is masked too. Ids keep dismiss, keys and hidden sets; sort and search run on the masked display name.
- Tests: `hooks/mask-views.test.ts` (RED first on 10 views, GREEN after the choke point). Long-name boundary test at 80 cols for waterfall, tree and cards: no 6+ char prefix of the token survives.
- Known gap (not changed): the token rule in `hooks/mask.ts` needs a non-word character before the prefix, so `x`*N glued to `ghp_...` is not masked. The boundary test uses a space before the token.
- Docs: office-video-gaps bundle now cites the shipped version 0.28.42 (original target 0.28.24 kept as a note).
- `npm test`: 687 pass, 0 fail.

## 0.28.42 (agent-office, video gaps executed and closed)

- Spec execution of `office-video-gaps` (T-401..T-404). The waterfall work (agora column and label, `◂ fim` / `< fim`, `aguarda 1ª ação…`) already shipped in #102 (0.28.24); this release proves it and closes the bundle.
- Traceability: U-401..U-405 and V-401 are in `hooks/video-parity.test.ts`; new B-401 (tie on the end goes to the first agent) and S-401 (a secret in an agent name is masked in the waterfall label) were added there.
- Fix (S-401, RED then GREEN): `hooks/compact.ts` waterfall labels now pass through `maskText` (the same masker as tool and detail output), so a `ghp_` token in an agent description no longer appears in the Waterfall. Other views' names are not masked yet (out of scope here).
- README: the desktop Waterfall capture is marked UNVERIFIED (no real desktop capture yet). The terminal capture at 80x24 and 200x60 was checked from real output.
- `0.28.24` in the bundle is superseded by this version number (the feature shipped as 0.28.24 in #102).
- `npm test`: 673 pass, 0 fail.

## 0.28.41 (agent-office, TypeScript warnings cleared)

- Strict validator: `claude plugin validate --strict` reported 27 TypeScript warnings (none is a runtime error): `hooks/compact.ts` 2, `hooks/register.tsx` 1, `dismiss-all.test.ts` 2, `integration.test.ts` 1, `real-render.test.ts` 10, `video-parity.test.ts` 3, `view-worktrees.test.ts` 8. Fixed with types and fixtures only: readonly tab tuples, `status: 'working'` (the valid `Status`), `workflow` as `{runId, agentIndex}`, `parentAgentId`, `AheadInfo` shape, `globalThis.setTimeout` as the other tests do, non-null after explicit `expect`, typed callbacks, an empty fragment instead of `null` child.
- Now `claude plugin validate --strict` exits 0 for the root and `plugins/agent-office`, so `npm run validate` exits 0. The `network.hosts` note is still printed (hooks reach no network host); it does not fail the run, so `network` in `plugin.json` is unchanged.
- No runtime change. `npm test`: 670 pass, 0 fail.
- Known follow-up, not in this release: `Hosts not declared` note in `plugin.json`. Declare `network.hosts` only if the plugin starts reaching a host.

## 0.28.40 (agent-office, state keys declared)

- Types contract: `autoView` (boolean), `dismissed` (string[]) and `scroll` (number) are declared in `'agent-office'` PluginState in `types/index.d.ts`, so `claude plugin validate plugins/agent-office` passes with exit 0 (it reported 3 undeclared-key errors in 0.28.39). `copied` was already declared.
- No runtime change. `npm test` is unchanged apart from the validator now passing.
- Known follow-up, not in this release: `npm run validate` runs `--strict`, so its TypeScript warnings (`hooks/compact.ts`, several `*.test.ts`, `register.tsx:756`) and the `network.hosts` note in `plugin.json` still fail it. Out of scope here.
- No contract test: hook modules cannot read source files, so the validator stays the drift guard.

## 0.28.39 (agent-office, wheel scroll, y copy, g to Árvore)

- Mouse wheel: the host raises `ui.scroll` on the pane body (wheel or scroll keys); the pane maps it to the same scroll as `j`/`k` in every tab and the detail view, 3 lines per tick (at most 5 ticks per event), disabled while searching. Click scroll on the notes and track stays. Natural direction is the host's; no Button/Box wheel prop, only `ui.scroll`. UNVERIFIED: real-trackpad check and wheel-up in the live panel.
- `g` on the Mapa tab opens the Árvore tab (tree mode and the drawn screen).
- `y: copiar` in the detail footer (also Mapa or the list with a selected agent) copies the plain-text detail masked through `$.ui.copy`; `copiado` shows for 2 s only when the host confirms. Capability `copy` stays `not-verified` (ADR 0002).
- Keyboard table lists `y` with its KEY_MAP label; shortcut rows quote the pt-BR labels.
- UNVERIFIED: live panel for dismiss, `e`, click scroll, real clipboard delivery of `y`, wheel natural direction.

## 0.28.38 (agent-office, dismiss and click scroll in every view, key audit)

- Dismissal and removal (`e`, `[x]`, `[x] remover`) apply in every view (Mapa, Árvore, Worktrees, Cards, Waterfall, Custo, Ferramentas, Workflow, app map and cards). A dismissed attention agent also vanishes; attention is never auto-removed.
- Custo hides removed agents' rows; totals include them with `(inclui removidos)`; "mais caro" / "maior consumo" are computed over all agents.
- Click scroll (`↑ mais` / `↓ mais` notes and scrollbar track, 3 lines per click; Cards by whole card) works in all 8 tabs. README updated.
- README: keyboard shortcuts audit from `KEY_MAP` (key x view tests, PR #126).
- UNVERIFIED: live panel for dismiss, `e` hotkey, click scroll in all tabs, real key delivery and `ctrl+x tab`.

## 0.28.37 (agent-office, dismiss alerts and click scroll)

- Failed cards and the orange "Precisa de você" banner are dismissed with `[x]` (banner) or `[x] remover` (failed detail), or hotkey `e` (`e: dispensar`, shown only while an alert exists). Failures also leave 2 min after the failure (`FAIL_HIDE_MS`); a failed retry restarts it. Dismissals persist (last 200). The `falha` counter ignores hidden failures.
- README: mouse scroll is by click on the `↑ mais` / `↓ mais` notes and the scrollbar track (3 lines per click); the engine has no wheel event for plugins. UNVERIFIED: live panel check.

## 0.28.36 (agent-office, README CLI standard)

- README documents the CLI visual standard (REQ-607).

## 0.28.35 (agent-office, every tab fits the pane)

- Every tab fits the terminal height: list tabs (Árvore, Waterfall, Custo, Ferramentas, Workflow) are a window with `↑ N mais` / `↓ N mais`, the pane reserves the hotkey rows so the footer is always visible, j/k scroll every list tab and the offset resets on tab change (REQ-603).

## 0.28.34 (agent-office, one active tab, one rule)

- The active tab (and filter button) is marked in the text, `[Mapa]`, so the host focus cursor can no longer be mistaken for it; tabs are plain buttons. The header rule is one solid line (slices touch) (REQ-602). UNVERIFIED: host focus rendering not captured.

## 0.28.33 (agent-office, rows cut with ellipsis)

- Every row of `renderCompact` is cut with `…` at the pane width (long Worktrees agent line, Mapa legend); no bare clip (REQ-606).

## 0.28.32 (agent-office, duplicate names #n)

- Duplicate agent names get `#n` in every tab (Waterfall, Custo, Ferramentas, Workflow) through one `uniqueNames` rule, and name truncation keeps the suffix (`QA: tes… #3`, new `clipName`) (REQ-605).

## 0.28.31 (agent-office, one time format)

- One time format on every screen: `mm:ss` under 1 h, `h:mm:ss` from 1 h (header, cards, Waterfall, Custo axes and rows). New `fmtDur`; `fmtMMSS`/`fmtHMS` are aliases. No more `11362s` or `183:11` (REQ-604).

## 0.28.30 (agent-office, one CLI footer)

- Footer rows keep a 2-column margin and never shrink their items: labels are full (`g: modo`, `o: ordenar`, `q: fechar`) in every tab (REQ-601).

## 0.28.29 (agent-office, tool line)

- Detail ANDAMENTO lines read `▸ <Tool> <target>`: no repeated name (`Skill Skill`), Skill shows the skill name, Bash shows its description (program only when absent, never a bare flag like `-d`). New `stats.toolLine` (REQ-504).

## 0.28.28 (agent-office, same footer in every tab)

- Footer hotkeys (`g modo · o ordenar · f só falhas · s buscar · v visão · q fechar`) are the same in every tab, Mapa, Custo, Ferramentas and Workflow included; one source, `footerRows`/`hotkeysFor` (REQ-503).

## 0.28.27 (agent-office, empty state)

- With no agents every mode shows only the waiting line and the legend: the horizontal rule between them is no longer drawn (REQ-502).

## 0.28.26 (agent-office, one app chrome)

- App surfaces (desktop, vscode, mobile): every mode and state (empty, running, detail) draws the same header from `appChrome` (`Office · repo · ⎇ branch · #sha`, `~$cost` when known, `0 falhas` plural, tabs). `renderCompact` takes `chrome: false` so the ANSI header and tab row are not drawn twice. Terminal unchanged. REQ-501.

## 0.28.25 (agent-office, grouped without Atenção block)

- Grouped mode drops the fixed "Atenção (N)" block also when worktrees exist: failed/attention agents already sit under their worktree divider; the "Atenção" pill on cards stays. App surface (register.tsx) has no equivalent block.

## 0.28.24 (agent-office, waterfall video gaps)

- Waterfall: `│` now column over the bars (bar wins) with an `agora` label under the axis; `◂ fim` (ASCII `< fim`) on the agent that holds the end, only with 2+ agents; queued agents show `aguarda 1ª ação…` instead of a bar.

## 0.28.22 (agent-office, short card)

- Pane body of 8 rows or fewer (`scroll.bodyRows`; 80x24 gives 6): a card is 4 rows (name + pill, model + status/time, borders) so one fits whole; the map's `n/total` notes are dropped there. Taller panes keep the full card.

## 0.28.21 (agent-office, narrow panel cards)

- Terminal compact threshold 60 -> 36 columns: the 53-column side panel (120x40) now draws bordered cards instead of one line per agent; below 36 stays list only.
- Short pane (bottom panel, up to 12 rows): header collapses to one title+counts line so the first card starts on row 3.
- Pane height now uses `scroll.bodyRows` (rows the host really shows) before the terminal rows.

## 0.28.20 (agent-office, Atenção fix)

- Grouped with no worktrees: the `Atenção (N)` block no longer repeats agents already under the state dividers (`Falhou ×N`, `Atenção ×N`); each agent appears once. With worktrees the pinned block is unchanged.

## 0.28.19 (agent-office, review fixes)

- Cards grid honours the pane height (whole card rows, j/k scroll) instead of overflowing.
- App: mode `map` draws the graphical grid again (default no longer shows the text map); `g` landing on `map` selects the map view so the Mapa tab matches.
- Grouped `Todos os cards` button targets `cards`, highlighted only in cards mode.
- `/office view cards` also sets mode `cards`; `g <mode>` validates like `mode <mode>`, case-insensitive.
- `v` footer label is just `visão` (cycle differs by surface). Cards grid reuses the card role/worktree helpers (subagente now shown). `VIEW_TABS` typed against `Mode` without a double cast.

## 0.28.18 (agent-office, video parity)

- Tabs: one list (`VIEW_TABS`) for terminal and app, in video order: Mapa, Árvore, Worktrees, Cards, Waterfall, Custo, Ferramentas, Workflow. Workflow is always listed (dimmed while no run exists).
- **Breaking change:** the terminal default mode is now `map` (centred org chart with bus, what `cards` was). `cards` is a new plain grid of all agent cards. `g` cycles 8 modes; `/office mode map|cards` accepted; `OFFICE_MODE=cards` or a persisted `cards` now shows the grid.
- Grouped with no worktrees: dividers per state (`Rodando ×N`, `Concluído ×N`, `Falhou ×N`, `Na fila ×N`); with worktrees unchanged.
- Attention pill label `Atenção` (was `Aguarda você`).
- `/office mode <unknown>` keeps the current mode and answers with the 8 valid modes.

## 0.28.17 (agent-office, header plan limits)

- Header: `5h N% · reinicia em Xh Ym` and `Semana N% · reinicia em Xd Yh` (plus `Semana <modelo>`) on an extra line in the terminal and app headers, only when `$.session.usage()` exposes plan limits (`rate_limits.five_hour` / `seven_day[_model]`, shape unverified). Missing, NaN or out-of-range data hides the segment. Elapsed keeps counting from the 1st agent.

## 0.28.16 (agent-office, central-gap connector, current prices)

- Terminal map: when a parent's children span 2+ rows, row 1 leaves a central gap between its middle cards (odd counts split larger on the left) and the parent's line descends through it to the next row's bus; it never crosses a card. The app map (flexbox, no bus) is unchanged.
- Price table (`hooks/price.ts`) moved to the current models agents run as aliases: Opus 5.5 $4/$20, Sonnet 5.5 $2/$10, Haiku 5.5 from $0.10/$0.50 per MTok (source: Claude models overview, checked 2026-11-15).
- App map scroll verified: every card is rendered and nothing clips the panel; the host panel scrolls, so no row window was added.

## 0.28.15 (agent-office, estimated agent cost, two-line titles)

- Per-agent cost is estimated from the agent's tokens x a per-model price table (`hooks/price.ts`, haiku/sonnet/opus), shown with the `~$` prefix in the card, the detail view and the cost view; "—" when there are no tokens. Tokens are one sum, so the split is an assumed 80% input / 20% output. The session total is unchanged.
- Long titles in narrow cards: the pill stays on line 1, the title wraps by word to a full second line and is cut with "…" only at its end (max 2 lines); a word is never split. Terminal and app.

## 0.28.14 (agent-office, nested map rows and mock card style)

- Terminal and app map: every parent lays its children in rows of up to 6 at the parent's width (no stacked column, no side trunk); card width 18..34 (app 18..26), columns drop to 1 before any data is cut; depth 10 then a "+N ocultos" marker; one bus per row with vertical drops.
- Map j/k scroll 3 lines, clamped, with "↑ mais" / "↓ mais".
- Cards: state pill on every card (replaces the ✓ prefix; the title shortens), persona · model · effort chips never split, footer tool chain cut per item with "…".
- Legend "j: desce" / "k: sobe" wrapped by whole item; detail view has a single "[← voltar]", no empty-row artefact.

## 0.28.13 (agent-office, dynamic card width)

- App map and grid: `appCardW(count, cols)` sizes cards between 15 and 26 cols so min(count, 6) fit one row; `appPerRow` caps at 6. Tests in `app-cards.test.ts` and `real-render.test.ts`.

## 0.28.12 (agent-office, smaller cards, line states)

- App cards 25% smaller: `APP_CARD_W` 34 -> 26 and no `paddingX`, so 4 fit in 120 cols (was 3). Content unchanged. Terminal cells have no font size, so text and icons keep the cell size; the box shrinks.
- Card line: the running segment blinks with the frame (`segTone`, off with reduced motion), waiting states draw white (`barTone`), a failed card gets the `error` background (`cardBg`) and its title/pill drop the tone color to stay readable.

## 0.28.11 (agent-office, root rule and detail scroll)

- Root rule from the design legend: one top-level agent keeps the Orquestrador root; two or more get a `Claude Code` root above them (terminal and app, `buildGraph`). Tests that locked "Orquestrador always" were updated.
- Detail: `j`/`k` scroll the body 3 lines per press; footer `b: voltar · p/n irmão · j: rolar ↓ · k: rolar ↑ · q: fechar`. Cards `j`/`k` confirmed as `scrollDown`/`scrollUp` (one card block per press).

## 0.28.10 (agent-office, 30 s expiry, detail redesign, docs)

- Concluído cards leave every view 30 s after the agent ends; Falhou and Precisa de você stay; a finished parent stays while a child shows. Header counters still count all (`hiddenIds`, failed no longer expires).
- Detail view redesigned: `← voltar (b)` + breadcrumb, state, `⧉ branch ⏱ time 31k tok ~$cost` (cost hidden while unknown), bar, then SOLICITAÇÃO / ANDAMENTO / CONCLUSÃO / CONTEXTO. Fixes: double `[ ]` around voltar and duplicated `b voltar`, bare token count, `~$ —`, stray `_` under the bar, repeated tool name in the timeline, prompt cut mid-word, sibling row wrapping and glued chips, long paths wrapping mid-path. Every line is cut to the pane width.
- Footer: `footerRows` groups keys (filtros | visão | sair | navegação), centres and wraps by width; `j`/`k` are visible items instead of empty hidden buttons.
- README (plugin and root): views, footer and keys, statuses, 30 s expiry, auto-update hook, restart note. `docs/images` renders were not regenerated (scripts/render-docs.ts needs bun or tsx, not installed here).

## 0.28.9 (agent-office, map wrap rule tested)

- The map's sibling layout is now the pure `mapRows` (solid bus when siblings fit one row, else rows of floor((w-2+2)/36) under a dashed trunk with a dashed bus per row), with tests. Root rule locked by test: the session is always the single root card (Orquestrador) over one or several top agents.
- `scripts/update-installed-plugins.sh` + `.githooks/post-merge` (`git config core.hooksPath .githooks`): a merge/pull that changes a `plugin.json` version updates the marketplace and the global install. Self-check `scripts/test-update-installed.sh`.

## 0.28.8 (agent-office, cards grid on the app surfaces)

- Desktop/VS Code/mobile card view now lays cards out in explicit rows by pane width (`appGrid`, 34-wide cards + gap 2) instead of relying on flex wrap, which rendered every card in one horizontal row. Narrower than one card: one per row, none dropped.

## 0.28.7 (agent-office, last card gaps vs the design image)

- A long branch wraps onto a second row (`⧉ spec/checkout-` / `api`), the role stays on the first; past two rows it ends in `…`.
- Card height follows content: no blank row when chips fit on one line. Siblings of different heights keep their connectors (each child bus hangs from its own card's bottom); scrolling still reaches every card.
- The Orquestrador card always shows `⎇ <branch>` of the session cwd when it is a git repo.
- The progress bar is always segmented: without step data it is 4 runs from state and real progress (green done, red failed, yellow waiting, blue live, grey left); ASCII uses `=` / `-`.

## 0.28.6 (agent-office, terminal cards like the design image)

- Terminal card chips read as text like the design and the Desktop chips: `🧭 Squad Leader · 👑 Opus · 🟢 baixo` (was `■ Opus ▁` glyph + bars), word-wrapped onto a second row when too long; cards are now 8 rows.
- Role on the branch row is just `orquestrador` / `agente` / `subagente` (no `L{n}` badge). ASCII mode drops the session persona emoji (no `??`).

## 0.28.5 (agent-office, org tree in 2D like the design)

- Map: top-level agents in one row under the Orquestrador; subagents stack vertically in their parent's column (terminal and Desktop). Spec `.specs/features/office-org-tree-2d`.
- Orquestrador card persona is `🧭 Squad Leader`; the app always keeps the Orquestrador box as root.

## 0.28.4 (agent-office, orchestrator card like the design)

- The orchestrator card is titled `Orquestrador` and its chip row reads `🎯 Orquestrador · Opus · baixo`, like every agent card, in the terminal and the Desktop app (was `Claude Code / Orquestrador`).

## 0.28.3 (agent-office, Warp video: back to the centred cards of the design)

- Regression from 0.28.0/0.28.1 (video 2026-11-14 12:41, Warp side pane): the cards view drew an indented column of narrow cards and, on a short pane, dropped the persona/model/effort row (dense/tight forms). The design (TELA 8, video 12:45) is the centred org chart with full cards.
- Cards view is the centred tree again: parent centred over its children, `┬ ┴ ┄` bus, siblings wrap into rows off a trunk; the app surfaces cap a row by `appColumns(containerPx)` again.
- Dense and tight card forms are gone: every card keeps its 7 rows; a short pane scrolls one card row per step (`scrollInfo.units`). Kept from 0.28.1/0.28.2: footer on the last row (B1), no expiry (B2), ellipsis on title and branch (B4), orchestrator freeze (B5), `⟳` workflow badge.
- Tests: `hooks/cards-centered.test.ts` restored; `hooks/cards-tree.test.ts` removed.

## 0.28.2 (agent-office, video regressions: titles and cards)

- A card title cut by the card width ends in `…` (it used to stop mid-word: "Operações bitwise 0b1010 e shi"). The title row takes the same ellipsis rule as the branch row (B4). Test: `hooks/cards-video.test.ts` (scenario of the 2026-11-14 video, 150 cols x 55 rows).
- Video check (0.25.0 installed): the cards cut at the pane bottom, finished cards gone after 30 s and the orchestrator stuck on `Rodando` were already fixed on 0.28.1 (B1, B2, B5); the `j: descer / k: subir` footer and the `↑/↓ mais cards` hints are not in 0.27+ code.

## 0.28.1 (agent-office, every card visible at any pane size)

- Pane rows: the cards view measures its own chrome (header, tabs, banners, footer) against the pane's `bodyRows` (or the viewport rows) instead of a fixed 9. The footer sits on the last row; blank rows fill what the cards leave (B1). The old 10-row floor is gone.
- Denser forms before any scroll: full 7 rows, then dense 6 (chips dropped), then tight 4 (no borders). A window scrolls only when even tight does not fit, and then it moves one card per step, never cutting a card (`scrollInfo.units`; `j`/`k` step by card).
- Deep trees keep the card on the pane: the indent is clamped so a card keeps `CARD_MIN_W` cols inside the pane (R2).
- No compact view expires a finished agent any more (tree, grouped, waterfall, cards, list and app cards): the header counts them all, so every view must draw them (B2). The 30 s expiry stays on the old map renderer only.
- The orchestrator card follows the agents: `Concluído` with its time frozen at the last end once every agent is final (B5). The header and the card agree.
- A branch cut by the card width ends in `…` before the role (B4).

## 0.28.0 (agent-office, indented card tree and workflow badge)

- Cards view is an indented tree (Grafo6): each child under its parent, `└─▸` for the last child and `├─▸` for siblings, joined by a `│` rail. Indent 2 cols per level to L6, then 1 col per level to L50 (L50 = 56 cols). The centred bus (`┬┴┄`) is gone. ASCII uses `+->` / `` `-> `` and `:` (CONNECTORS in vocabulary.ts).
- Nothing is hidden: cards shrink to 20 cols before they would leave the pane. shortcut: a pane narrower than indent + 20 cols clips the deepest cards, a horizontal scroll would fix it.
- Running edge: only the connector into a running child cycles its dash (`╌ ┄ ┈`) per frame; other edges are a static dim `─`. Reduced motion and NO_COLOR are static.
- Workflow badge: a card whose agent belongs to a workflow run shows `⟳ <runId>` in #FF8FB1. Node carries `workflow` (runId from the WfAgent data). The engine gives no workflow name, so the run id is the label.

## 0.27.0 (agent-office, deeper graph, simpler scroll, encoded cards)

- Depth limit 20 to 50. The descer/subir buttons are gone from the footer; the cards pane shows the position as `n/total`.
- Mouse wheel is not exposed by the engine (no event in types or JSX), so j/k remain as invisible hotkeys.
- Terminal cards: model glyph and colour, effort bars, `L{depth}` badge. Not done: `└─▸` indented connectors, workflow badge.

## 0.26.0 (agent-office, the cards pane fills the terminal and has a scrollbar)

- Default is every card open: the tree no longer folds identical siblings into `Rodando xN`; that is opt-in with `g` (state item `tree:fold`, was `tree:all`).
- Tabs scroll horizontally on a narrow pane and keep the active one visible; READMEs describe the layout, breakpoints, scrollbar and keys.
- Root cause of the half-empty pane: the cards window height came from the viewport rows capped at 30 minus the chrome. The cap is gone: the window follows the pane (`bodyRows`) or the terminal rows, so it grows and shrinks on resize.
- A vertical scrollbar (track `░`, thumb `█`, `|` and `#` in ASCII) sits on the last column when the cards overflow; the cards re-wrap one column narrower to make room. j/k still scroll and a stale offset is clamped on resize.

## 0.25.0 (agent-office, one RunModel for both renderers)

- App cards and the App map now read the same RunModel nodes as the Terminal cards (`appCards` / `appMap` take `model`, built from the agents when absent): state, persona/model/effort and tool steps come from the `RunNode`. `AppCard` gains `runState` and `stalled`. The AgentLike-only path is gone; `register.tsx` passes the one model it already builds.
- Visible App output is unchanged. The only addition is the `stalled` flag, which the Terminal already showed (state pill) and the card now carries.
- needs-you stays hidden until the engine tells a pending human dialog from any permission check (ADR 0002 note).

## 0.24.0 (agent-office, lifecycle and worktree status from the flow rules)

- Stalled overlay ("Parado sem sinal") only from Rodando: a queued agent (no tool yet) never reads as stalled after 10 min.
- Lifecycle arrows as one pure reducer (`nextState` in run-model.ts): queued to running on the first tool, running to done, failed, stopped, needs-you or stalled, failed to running on retry, needs-you to running or paused, paused to running. Any other event leaves the state unchanged.
- Worktree divider reads `pronto` when every agent of the worktree is done and none failed.
- Not shipped (no engine event or action yet): the needs-you producer (the `tool.check` event fires for every permission decision, not only for a pending dialog, ADR 0002), pause and resume, and the App surface, which still draws the cards from the agent records instead of the RunModel nodes.

## 0.23.0 (agent-office, the design header in the terminal)

- Header of the terminal views follows the design top: `Office · project · ⎇ branch · #session` with the session cost on the right (tokens when the engine gives no cost), a line with the time and the coloured counts (`rodando`, `concluídos`, `falhas`, then the ETA), and one full-width bar segment per agent in its state colour. The rounded header box and the `Geral` line are gone.
- Alerts are banners: one rounded box per agent that failed or needs the user, with its message and `[Ver]` to open it. Two boxes at most, the rest on one line.
- View tabs under the banners: `Mapa`, `Árvore`, `Worktrees`, `Custo`, `Ferramentas` (`Workflow` while a run exists). A click picks the view; `g` still cycles.
- Not shipped (no engine support yet): the `Pausar`, `Reiniciar`, `Decidir` and `Tentar de novo` buttons of the design.

## 0.22.0 (agent-office, the design card in the terminal, always full, the pane scrolls)

- Terminal cards follow the design card (Proto5 / Chips5): title with the state pill on the right (`Concluído`, `Rodando`, `Falhou`, ...), the persona · model · effort chips, the worktree (`⧉`) or branch (`⎇`) with the role on the right, one bar segment per tool step (width by duration, red on a failed step, the live one last), and the status with cost and time (`~$0,30 · 00:16`; the percent stands in when there is no cost).
- A card is always these 7 rows: the dense 3-row cards of 0.21.1 are gone. A tree taller than the pane shows a window that scrolls one level per press (`j` desce, `k` sobe), with a note above and below saying where the rest is. No card is dropped.
- A title too long for the row keeps the row to itself; the pill gives way (glyph and border still carry the state).

## 0.21.1 (agent-office, no card is ever hidden, 20 levels)

- Cards view: the "+N cards ocultos" cut is gone. When the full 7-row cards do not fit the pane height, every card is drawn dense (3 rows: border, one line with state, name, metric and time, border with role and worktree), so all agents stay on screen.
- Depth: agents nest up to 20 levels (was 10); every level is drawn under its parent.

## 0.21.0 (agent-office, one view in the terminal)

- Terminal: the boxed org chart is gone. The centred cards are the only map of the terminal and always the opening view; `v` alternates cards and tree, and `/office view map` or `OFFICE_VIEW=map` land on the cards too. The app surfaces keep their own map.
- The header box reads `Office Agent Monitor` on the full layout.
- Empty session: the orchestrator card is drawn centred with the waiting line centred under it, instead of a bare line of text.
- The `Geral` line and the legend are centred with the tree.
- Footer: the hint tail (`Tab entre cards · Enter detalhe · …`) is dropped before the hotkey row can wrap; on very narrow panes the labels shrink to the bare keys.

## 0.20.2 (agent-office) and personas 0.1.2 (English persona names, single router source)

- agent-office: persona names are English (`Specialist`, `Architect`, `Mid-level`, `Intern`; the rest unchanged). The pt-BR names (`Especialista`, `Arquiteto`, `Pleno`, `Estagiário`) stay as aliases for the same persona in `chips()`. Persona, model and effort are also read from their icons when the words are missing.
- personas: the UserPromptSubmit hook runs the script named by `MODEL_ROUTER_HOOK` when set, else the bundled `hooks/model-router.sh`.

## 0.20.1 (agent-office, roles and motion on the app map)

- App surfaces (desktop, vscode, mobile): every map card names its role (`orquestrador`, `agente`, `subagente`) on the worktree line, the same depth rule as the terminal cards.
- Motion: the running glyph spins, the bar of a running leaf without a real percent sweeps, and a lit dash runs along the dashed trunk and row buses that lead to a running agent. All static with reduced motion.

## 0.20.0 (agent-office, centred and animated card tree in the terminal)

- Cards view (terminal default): the tree is centred. Each parent card sits centred over its children and the whole block is centred in the pane; the connector leaves the parent at the bottom centre (`┬`) and enters each child at the top centre (`┴`). Subtrees sit side by side; siblings that do not fit wrap into rows hung off a dotted trunk on the left of the block.
- Roles on the bottom border of every card: `orquestrador` (main session), `agente` (top level), `subagente` (deeper). A card in a linked worktree also carries `⧉ branch` there. The full-width worktree dividers of the cards view are gone.
- Animation: a bright pulse runs along the dotted bus of every row that has a running child (off with reduced motion); the spinner glyph and the bar shimmer stay. Each drop takes the colour of its child's state.
- Responsive: rows are packed by the real pane width (60 to 200+ columns tested), no row is ever wider than the pane and every card stays closed. All card tops share one 8-row lattice, so the "cards ocultos" cut never slices a card.
- "delega 1 filho" is singular.

## 0.19.6 (agent-office, the terminal opens on the cards of the design)

- Terminal: a session now opens on the cards view (design Term5, TELA 8: header box, `Geral` bar, parent card, dotted bus, 34-col sibling cards, legend) instead of the boxed org chart. The app surfaces (desktop, vscode, mobile) keep opening on the map of Proto5. The surface is read at session start or, when the event does not carry it, at the first render; an explicit `v`, `/office view` or `OFFICE_VIEW` always wins.
- The boxed org chart stays one `v` away in the terminal (`/office view map`).

## 0.19.5 (agent-office, the app map follows the terminal rules)

- App surfaces (desktop, vscode, mobile): siblings that do not fit one row now split into rows of `(cols - 2 + 2) / 36` cards hung off a dashed trunk on the left, each row under its own dashed bus (same rule as the terminal 0.19.4). Siblings that fit keep the single solid bus of Proto5. Before, `flexWrap` broke the bus mid-row.
- A single top-level agent without children is drawn as the root card; before it fell into "Aguardando agentes" because the root is now the agent itself (0.19.2).

## 0.19.4 (agent-office, wrapped sibling rows hang off a dotted trunk)

- Many siblings (rows that wrap): the left trunk and each row bus are dotted and dim (`┊` and `┄`; ASCII `:` and `.`), so the rows no longer read as a frame. A single row keeps the solid bus of the design.

## 0.19.3 (agent-office, Tab focus no longer paints a box border)

- In the terminal map every cell of a box was a clickable node, so the focused box had its top border painted as a solid bar. Now only the title row is a Button; borders, connectors and the progress bar are plain text.

## 0.19.2 (agent-office, map matches the Office Agent Monitor Redesign PDF)

- Root box is the orchestrating agent itself (design pages 1 and 3): when the session has a single top-level agent, it is the root of the map in the terminal and in the app; the "Claude Code" session box only appears above several top-level agents.
- Terminal boxes are 30 columns wide (4 per row from 128 columns): line 2 is persona · model (the dot is dropped before anything is cut), and the effort moves to the progress line (`▰▰▱▱ 45% 00:14 🟢 baixo`).
- Map footer: `visão (mapa › árvore › cards) · só falhas · fechar · Tab mover · Enter abrir`.

## 0.19.1 (agent-office, the terminal map is boxed from the first frame)

- Root cause of "the CLI layout did not change after the reload": with no agents yet (a fresh session, right after `/reload-plugins`) and in side panes narrower than 40 columns, `renderBoxMap` returned null, so the pane fell back to the old one-line text map ("Office · … · 0 rodando"). Agents only appear later, so the first thing seen was always the old layout.
- No agents: the map draws its header, the root "Claude Code / Orquestrador" box and "Aguardando agentes… use o Claude normalmente" (a filter with no match says so instead).
- Narrow panes: boxes shrink to the pane (`boxWidth`, even widths from 38 down to 24); only panes under 26 columns keep the text map.
- One sibling per row (narrow pane): the parent sits over the trunk column, so its stub meets the children's axis (`┤` junction, no off-by-one `┴┐`).
- New real-pane tests: fresh session at 100 columns and a 34-column side pane both draw boxes.

## 0.19.0 (agent-office, the map is the default view on every surface)

- `initialUi().view` and the `view` atom now default to `map` (`OFFICE_VIEW=compact` still overrides; `v` cycles map > tree > cards).
- Terminal: new boxed org chart (design Term5 "Mapa"): header (Office Agent Monitor, project, branch, session; overall progress, elapsed, estimate), root box, bus, one box per agent (glyph and name, persona / model / effort with icons, branch or worktree, bar, percent, time), grandchildren boxed under their parent. Border colour is the state. Placement uses display width, so emoji never break the right border. Siblings that do not fit wrap to a new row joined by a trunk. `OFFICE_ASCII` draws `+ - |` and drops the icons, `NO_COLOR` drops colour. Panes narrower than one box (or without agents) keep the text map.
- Desktop, VS Code and mobile: the map is a graphical org chart of Box cards (stub, bus, stub into each child, children stacked under their parent; the connector into a running child uses the run tone), each card opens its detail. `appMap()` in `app-cards.ts` builds the tree from the same Graph.
- Terminal boxes are 30 columns (3 to 4 per row on wide panes); the bus has a junction at every child centre and each box top has a matching `┴`; wrapped rows hang from a left trunk; line 3 is the branch or worktree, else the tool or state, never blank; line 2 truncates with an ellipsis. The root box reads `Claude Code` / `Orquestrador`.
- App pane (Proto5): header (project, branch, elapsed, counts), one segment per agent, failure banners with [Ver], tab row (Mapa default, Árvore, Worktrees, Workflow, Custo, Ferramentas), cards with status pill, branch tone, progress and now/time; selecting a card opens the detail beside the map on wide panes, full screen on narrow ones.
- Pane sizing in the map view follows the boxed chart.
- Not verified: the desktop render (no app available here; covered by an element-tree test only) and terminal glyph widths on a real terminal (ambiguous-width glyphs such as the branch symbol).

## 0.18.1 (agent-office, cards really render: parent card and bus)

- Root cause of "still no boxes" on 0.18.0: `installed_plugins.json` held a project-scope install of agent-office pinned to 0.17.0 for the project the session runs in (its `startUi` opens the map view, one line per agent). Project scope wins over the user-scope 0.18.0, so the fresh session never ran the new code. `claude plugin update agent-office@office --scope project` (from that project) fixes it. 0.18.0 itself already drew boxes through the real pane.
- New end-to-end test `real-render.test.ts` (register, session.start, 12 spawns, ui.render of the Pane at 110 and 200 columns) reads the rows the pane draws; it also proves a stale map view does not survive session.start.
- Cards view now draws the main session as the parent card ("Claude Code / Orquestrador") with the dotted bus down to its sibling cards (design TermCards); before, top-level agents floated without a parent. 110 cols fit 2 siblings per row, 120 fit 3, 200 fit 5 (`(cols - 5 + 2) / 36`).
- Bus and vertical glyphs honor NO_COLOR.

## 0.18.0 (agent-office, terminal opens on boxed cards)

- Root cause of "no boxes": the session opened in the map view (`view: 'map'`), which draws the Round 5 tree, one line per agent. The boxed cards (34-col, 7-line, side by side, dotted bus, worktree dividers, overflow row) only existed in the compact view, one `v` away. `startUi` and the `view` atom now default to compact + cards; `v` still cycles cards > map > tree.
- Cards view pins failure and decision rows (`✗`, `◆`) above the boxes, as the tree already did (Term5).
- One hint row: the map/tree view no longer draws the monitor's static key line above the live hotkey row.
- No change to the design canvas; ASCII fallback (`OFFICE_ASCII`) unchanged.

## 0.17.0 (agent-office, chips reach the installed plugin)

- Root cause of "nothing shows": PRs #32/#33 shipped without a version bump, so installs stayed on cached 0.15.2. Bumped to 0.17.0; run `claude plugin marketplace update office` then `claude plugin update agent-office@office` and reload.
- Terminal cards show `🎨 UX/UI · 🎼 Sonnet · 🟢 baixo` on one line (two lines when wider than the card), the task as title, long titles wrap to a second line. A description without the prefix takes model and effort from `subagent_type` (rapido, padrao, profundo).
- App cards: chips are filled (`userMessageBackground`).

## Unreleased (previous)

- App surfaces (`desktop`, `vscode`, `mobile`) now draw the Chips design as graphical cards (Box/Text with rounded border by state, title, chip row, bar, percent and time, theme-key colors for light/dark) instead of the terminal's text box; the terminal keeps the text cards unchanged. Only the cards view; other views stay text on the app. New `hooks/app-cards.ts` (`isAppSurface`, `appCards`). The engine has no raw HTML element: the app draws these through its own Box/Text.
- Agent cards show chips with icons: persona, model (🪶 Haiku, 🎼 Sonnet, 👑 Opus) and effort (🟢 baixo, 🟡 médio, 🔴 alto), parsed from the description `<icon> Persona · <icon> Model · <icon> esforço: task`; the task is the card title. Terminal card is now 7 lines. Description without the format falls back to `🤖 Agente`.

## 0.16.0 (agent-office, T-014 leftovers, T-015 docs and CI)

- The running spinner glyph now cycles with the frame in the tree, cards and waterfall renders; it stays fixed in reduced motion
  and ASCII (AC-045/046, tested through `renderCompact`). The bell is not wired: there is no pending-decision state (`◆` needs
  T-011), so AC-045's bell is unmet.
- README states what ships, the keys (g, o, v, f, s, b, p, n, q), the `OFFICE_*` variables, what is terminal only and what is not
  verified in the Claude app. `docs/privacy.md` checked, unchanged.
- Allow, Decline, Stop, Retry, Pause and open-in-chat stay hidden: T-011 and T-012 are BLOCKED until the manual probes in ADR 0002
  are run (user decision). No permission or `tool.check` code.
- CI: the `claude plugin test` step stays non-blocking (CLI/runtime availability in CI is unverified) and now prints `SKIPPED`
  explicitly when the subcommand is missing.
- Coverage of 93% is not measurable with the current runner (`coverage-report.md`).

## Unreleased (agent-office, PR 19 findings)

- Security: `+N commits` runs only `rev-parse` / `rev-list` / `symbolic-ref` through `env GIT_CONFIG_NOSYSTEM=1 GIT_OPTIONAL_LOCKS=0
  git -c core.fsmonitor=false -c core.hooksPath=/dev/null`, and only for the session repo or its `.claude/worktrees/<name>`
  (textual check; a symlink inside the repo still escapes it). Other cwds omit `+N`.
- Workflow agents: the probe (2026-11-05) shows `agent.spawn` returns the `agentId` and `SubagentStop` carries it, so the end is
  matched; a stop that arrives before the spawn resolves is applied afterwards; a workflow agent with no `agentId` ends as
  "Interrompido" (unknown end) instead of staying active for ever.
- ETA is dropped when any open agent is of another or unknown model; the worktree divider masks branch, path and base; `f` and
  `s` are hidden in Cost, Tools and Workflow; detail links honor the ASCII vocabulary.

## Unreleased (agent-office, T-007 to T-010 integration)

- `agent-office`: the Cost, Tools and Workflow views are reachable with `g` (Workflow only while a workflow run exists);
  the compact render now gets the RunModel with the main session's tokens. The main session's own `turn.step` tokens were
  never summed (the usage was read only for subagents), so the total stayed `partial` for ever; fixed.
- Header shows `tokens N` with `parcial` when something is unknown (the dead per-agent cost read is gone); the session USD
  appears only when `$.session.usage()` gives it.
- Grouped mode nests each agent under its worktree divider (once). `base <base> +N commits` uses the real base (upstream or
  `origin/HEAD`), runs in the background with a 2 s limit and a 30 s cache, and is omitted on any failure.
- Detail screen is `view-detail` for both views (every agent-provided text masked); an agent that left the list falls back to
  the list with a warning. ETA counts only same-model agents still running and uses the parallelism seen in finished runs.
- Workflow agents are grouped by `workflow.runId` (phases and rounds are not available from the engine).

## 0.1.2 (agent-office 0.15.3)

- `agent-office`: agents spawned with `isolation: "worktree"` were never marked as worktree agents. `agent.spawn`'s input
  carries no `isolation` (only the Agent call does), so the spawn was pinned to the session's cwd and the `⧉ worktree`
  group never showed. The Agent call's input is now read at `tool.call` and the spawn takes it from there; the agent's
  cwd comes from its first file inside `.claude/worktrees/`.

## 0.1.1 (agent-office 0.15.2, personas 0.1.1, learning 0.1.1, laya 0.1.1)

- `agent-office`: redraw timer could be armed twice by overlapping `schedule()` calls (timers multiplied); a
  generation counter now lets only the newest one arm it. Widths measured in terminal cells (CJK/emoji = 2), so wide
  labels no longer break card borders. TodoWrite/TaskUpdate ignore malformed entries and unknown statuses. Quota
  detection no longer matches "credit card" or a stray "429". Session start also resets sort, width and the session-id
  fallback. `/office view` without a value toggles and refuses unknown values; `v` resizes the pane. Observer hooks carry
  `.catch` and fire-and-forget calls never leave unhandled rejections. Help lists the real hotkeys; subcommands are
  case-insensitive; the hidden-cards hint counts cards. `tsc` clean.
- `personas`: router hook finds Python as `python3` or `python` and reads stdin as UTF-8 (Windows).
- `laya`: MCP starts through `scripts/laya-mcp.sh`, which fails fast with a clear message without `LAYA_HOME` or `uv`.
- `learning`: own MIT `LICENSE` and a NOTICE for the CC BY 4.0 `task-observer` skill.
- Every plugin: README, LICENSE, homepage/repository/keywords/icon in `plugin.json`.
- Installer: rejects unknown flags, `--scope` needs a value, scoped uninstall, tolerant re-run (marketplace refresh),
  Windows `.cmd` shim support, usage via `npx github:lucasnpinheiro/office` (the npm package is not published).
- Docs: README rewritten with the verified CLI commands, update/troubleshooting; CI validates with `--strict` plus a
  non-fatal `--profile directory` step and a router-hook smoke test.

## 0.1.0

- First public export.
- `agent-office` 0.12.1: animated agent monitor mod (`/office`).
- `personas`: `rapido`/`padrao`/`profundo` agents, persona docs, optional `UserPromptSubmit` tier router (Laya optional).
- `learning`: `task-observer` skill (CC BY 4.0, Eoghan Henn), empty log template, CLAUDE.md snippet.
- `laya`: MCP wiring, usage skill, compose reference. Laya itself is not bundled.
- Plugin icons (512x512). `claude-office` installer (`npx`), `scripts/sync-from-agents.sh`, `scripts/check-sanitized.sh`.

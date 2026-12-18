# PMO Kanban

A multi-bot PMO Kanban & Proposals plugin for [Orca](https://orca.dev), built on top of [`ablause/orca-bot-inbox`](https://github.com/ablause/orca-bot-inbox) (MIT License).

Designed **narrow-sidebar-first** for Orca's right sidebar (300–380 px) with an ultra-compact single-row tab bar, a micro health pill, vertical collapsible swimlane accordions, and a dedicated **PMO Proposals** tab — and automatically expands into a full multi-column Kanban & Swimlane Matrix in wide containers (`>= 680 px` or a `.pmoboard` custom editor tab).

![PMO Kanban board organizing multi-bot items across status columns and workstream swimlanes](assets/cover.png)

## Features

- **Narrow-Sidebar-First Layout + Wide `.pmoboard` Expansion**:
  - **Single-Row Top Bar (~36 px)** with three crisp tabs and live numeric badges:
    - **`Inbox` / `待办`**: fast Needs-you-first triage list (deadlines first, then oldest) with 2-line rows, inline multi-question replies, snooze, and linked PR chips.
    - **`Lanes` / `泳道`**:
      - In the narrow sidebar (`< 680 px`): **vertical collapsible swimlane accordion** (`[color dot] Lane Name` + `N needs · M active · K 7d`) with zero cramped horizontal column scrolling.
      - In wide views (`>= 680 px` or `.pmoboard` custom editor tab): automatically expands into full **Status Columns** (`Needs you` | `In progress` | `Waiting` | `Planned` | optional `Done (7d)`) with a clean toggle to **Swimlane × Status Matrix**.
    - **`PMO` / `提案`**: 3-part executive PMO briefing (**In Progress** mainline status, **Next Steps & Watchlist** dismissible follow-ups, and optional **Dispatchable Tasks** with 4-second undo countdown, immediate **Send now**, **Dismiss / Restore**, prompt preview, and **Open Bot Chat**).
  - **Micro Health Pill (~24 px)**: single-line live status (`2 active · 1 idle WT` / `在跑 2 · 闲置WT 1`) with click-to-expand worker & idle-worktree drawer, compact `7d` Done toggle, and collapsible bot/search filter strip.
  - **One-Click Wide Board & Detachable Window**: click the expand icon in the top bar (or **`+` → PMO Kanban Board**) to open a full-width `.pmoboard` custom editor tab alongside a collapsible PMO proposals bar — and drag the `.pmoboard` tab into a standalone Orca window whenever you want a dedicated board view.
- **Orca `>=1.4.300` Sidebar & Rail Integration**:
  - **Instant-Return Kept Panel (`whenHidden: "keep"`)**: preserves scroll position, expanded cards, and unsent drafts across sidebar switches with zero frame-side polling loops (relies on worker pushes + light visible-only relative-time ticks).
  - **Left-Aligned Status Bar Badge (`alignment: "left"`)**: sits cleanly at the bottom-left beneath Orca's left App rail with a live Needs-you counter.
  - **Optional Left-Rail `Tasks` Shortcut Bridge (`replaces: "view.tasks"`)**: clicking **Tasks** in the left rail (or running its shortcut) opens PMO Kanban directly; toggle **Settings → Plugins → PMO Kanban → Open PMO Kanban from Tasks** (`interceptTasksView`, on by default) off at any time to pass straight through to Orca's built-in Tasks view.
- **Universal PMO Proposals Protocol (`PmoFeed` v1)**:
  - Works out of the box both locally and across **paired remote Orca servers** with zero SSH or network configuration.
  - Supports **two discovery sources** (loaded off the critical path in the background, strictly capped `<= 128 KiB`):
    1. **Zero-Config Native `[PMO]` Item Auto-Discovery**: publish any open bot item whose title starts with `[PMO]` (or whose description contains a ` ```pmo-proposals ` block). Pure `[PMO]` feed carriers are automatically hidden from regular Inbox/Lanes rows unless their status is `needs_you`.
    2. **Optional Local File (`pmoFeedPath` setting)**: point to a local JSON file (supports `~` expansion, e.g. `~/.orca/pmo-board.json`). When both sources exist, the newer `generatedAt` timestamp wins.
- **Reliable Inline Needs-you Replies & Triage**:
  - Expand any card for single- or multi-question decisions, suggested replies (recommended first and starred), `Other…` custom reply input, **4-second Undo** + **Send now**, **Snooze**, linked GitHub PR CI status, Markdown details, activity history, and **Open chat**.
  - Sends waking `--type handoff` mail (`orca orchestration send --to bot:<bot> --type handoff --item <n>`) for both local and paired-server bots, surfacing any real CLI error inline with one-click retry and **Open chat** fallback.
  - Orca lets only the bot write its items, so the reply asks the bot to record your answer and move the item out of Needs you (`orca bot item set <n> --status in-progress --comment …`). Until it does, the card shows as waiting on the bot here, while Orca's own Items view still lists it under Needs you.
  - Full keyboard support (`J`/`K`, `1`–`9`, `Enter`, `←`/`→`, `R`, `C`, `?`).
- **User-Configurable Workstream Swimlanes**:
  - Starts cleanly with zero hardcoded lanes — automatically groups by Orca's native **Bot Groups** (plus individual ungrouped bots).
  - Built-in **Swimlane Config Modal** with bot chips, fallback keywords, color swatches, reordering, and **Export / Import JSON**.
- **Fast Two-Phase Progressive Refresh & Byte Budgets**:
  - Instant cached first paint from plugin storage; Phase A fetches only open items (`OPEN_PARALLEL=8`), while Phase B loads recent `Done (7d)`, worktree health, and PMO proposals asynchronously.
  - Hard UTF-8 byte caps on every IPC payload (`board.load <= 512 KiB`, panel push `<= 240 KiB`, `board.proposals <= 128 KiB`, per-avatar cap `<= 48 KiB`).
- **Native Localization**: English (`en`), Simplified Chinese (`zh` / `简体中文`), French (`fr`), and Korean (`ko`), auto-detected from system locale by default.

## Install

Requires Orca `>=1.4.300` with at least one bot.

```sh
orca plugin install liujin112/orca-pmo-kanban
```

Once enabled, open **PMO Kanban** from the right sidebar, the bottom-left **PMO** status bar counter, or the left-rail **Tasks** shortcut (controlled by `interceptTasksView` in plugin Settings).

## PMO Proposals Protocol (`PmoFeed` v1)

### Option 1: Zero-Config Cross-Host `[PMO]` Bot Item (Recommended)

Have any local or paired-server bot maintain an open item whose title starts with `[PMO]` (for example, `[PMO] Tonight Proposals`) and post the latest fenced ` ```pmo-proposals ` JSON block in a comment or in the item description. The newest valid comment is read across every page of the item's activity, and the description wins when its `generatedAt` is newer, so a publisher can keep the live briefing in the description instead of growing the comment list:

````markdown
```pmo-proposals
{
  "version": 1,
  "generatedAt": "2026-01-15T17:30:00Z",
  "windowLabel": "Evening Briefing",
  "summary": "Mainlines steady; 1 follow-up and 2 background tasks ready.",
  "alerts": [
    { "level": "warn", "text": "Shared GPU queue is busy until 21:00." }
  ],
  "inProgress": [
    {
      "id": "m-pipeline",
      "mainline": "Data Pipeline",
      "status": "on_track",
      "summary": "Stage 2 batch finished cleanly; final shard running.",
      "bot": "data-bot"
    }
  ],
  "followUps": [
    {
      "id": "f-review",
      "kind": "next",
      "title": "Confirm ablation metrics before release",
      "detail": "Sign off on the summary table once the final shard lands.",
      "bot": "research-bot",
      "source": "After #42 completed"
    },
    {
      "id": "f-watch",
      "kind": "watch",
      "title": "Watch evening GPU queue contention",
      "detail": "Peak load expected between 20:00 and 22:00."
    }
  ],
  "proposals": [
    {
      "id": "eval-sweep-01",
      "category": "gpu",
      "usesGpu": true,
      "title": "Run validation eval sweep",
      "rationale": "Unblocks tomorrow's checkpoint selection",
      "goal": "Benchmark candidate checkpoints on the standard validation split",
      "bot": "data-bot",
      "eta": "3h",
      "deliverable": "Metrics comparison table posted to item #42",
      "prompt": "Run the validation benchmark on checkpoints A and B and post the summary table."
    },
    {
      "id": "lit-diff-02",
      "category": "cpu",
      "usesGpu": false,
      "title": "Survey retrieval baselines",
      "goal": "Compare recent zero-GPU retrieval approaches and draft an ablation plan",
      "bot": "research-bot",
      "eta": "30m",
      "deliverable": "1-page summary note in docs/",
      "prompt": "Compare recent retrieval baselines and write a concise ablation plan."
    }
  ]
}
```
````

- `inProgress`, `followUps`, and `proposals[].rationale` are all optional (backward-compatible with existing v1 feeds), and `proposals` may be `[]` when no background tasks need dispatching.
- `environment` on each proposal is optional — when omitted, PMO Kanban automatically resolves the target bot's local or paired-server environment from discovered bots (`orca bot list`).
- Clicking **Dispatch / 派发** starts a 4-second undo countdown (with **Undo** and **Send now**) and dispatches via `orca orchestration send --to bot:<bot> --type handoff --subject '<title>' --body '<prompt>'` (passing `--on <env>` for paired servers, with automatic `--environment <env>` fallback). A proposal id is sent at most once, even when the sidebar and the wide board both dispatch it.

### Option 2: Local JSON File (`pmoFeedPath`)

For single-machine setups, set **Settings → Plugins → PMO Kanban → PMO proposals feed file** (`pmoFeedPath`) to a local file path such as `~/.orca/pmo-board.json` containing the same v1 JSON object.

## Custom Swimlanes JSON Example

Click the sliders icon in the top bar (or paste into **Settings → Plugins → PMO Kanban → Workstream swimlanes (JSON)**):

```json
[
  {
    "id": "product",
    "name": "Product & UI",
    "color": "blue",
    "bots": ["frontend-bot"],
    "keywords": ["ui", "design", "checkout"]
  },
  {
    "id": "data-ml",
    "name": "Data & ML",
    "color": "emerald",
    "bots": ["data-bot"],
    "keywords": ["dataset", "pipeline", "eval"]
  },
  {
    "id": "research",
    "name": "Research",
    "color": "violet",
    "bots": ["research-bot"],
    "keywords": ["paper", "benchmark"]
  },
  {
    "id": "platform",
    "name": "Platform",
    "color": "amber",
    "bots": ["infra-bot"]
  }
]
```

Allowed palette colors: `blue`, `emerald`, `violet`, `amber`, `rose`, `cyan`, `slate` (or a `#RGB` / `#RRGGBB` hex value).

## 中文快速上手

1. **安装插件**（需 Orca `>=1.4.300`）：

   ```sh
   orca plugin install liujin112/orca-pmo-kanban
   ```

2. **窄侧边栏优先体验 & Orca `>=1.4.300` 原生集成**：
   - 顶部单行切换 **待办 / 泳道 / 提案** 三个标签页，右上角集成 **刷新 / 宽屏打开 (`.pmoboard`) / 泳道配置**；`.pmoboard` 标签页也可直接拖出为独立窗口。
   - **侧栏保活（`whenHidden: "keep"`）**：切换侧栏标签页时保留滚动位置、展开卡片与草稿，后台仅依赖 Worker 推送，无前端轮询负担。
   - **左下角状态栏 & 左侧 `Tasks` 快捷入口**：`PMO` 计数徽章位于状态栏左下角（`alignment: "left"`），点击左侧栏 **Tasks** 即可直达 PMO 看板（可在插件设置中关闭 `interceptTasksView` 恢复 Orca 原生 Tasks 视图）。
   - **微健康状态胶囊**：单行显示 `在跑 N · 闲置WT M`，点击展开运行中 Agent 与空闲工作树列表；同行一键开关 `7天完成` 与筛选栏。
   - **泳道折叠视图**：在右侧窄栏自动切换为垂直可折叠泳道手风琴，无横向挤压；在宽屏 `.pmoboard` 标签页自动切换为完整 **状态列** / **泳道矩阵** 看板。
3. **PMO 任务提案协议**：
   - 零配置跨主机：任意机器人创建标题以 `[PMO]` 开头的事项，并在评论或描述中附上 ` ```pmo-proposals ` JSON 代码块即可自动发现（跨配对远程服务器无需 SSH）。
   - 支持本地文件：也可在插件设置中配置 `pmoFeedPath`（如 `~/.orca/pmo-board.json`）。
   - 在 **提案** 标签页按 **在干的事怎么样了**、**后续待办 & 可关注**（支持单项消除与恢复）、**可派发后台任务**（空时自动隐藏；支持一键 **派发** 含 4 秒撤回与立即派发、**跳过 / 恢复** 与跳转机器人对话）三段式清晰展示。

## What It Is Allowed to Do

PMO Kanban runs as a `trusted-worker` plugin so its Node worker can invoke the local `orca` CLI and read bot avatars or an optional local PMO feed file from disk:

- **Bot items & PMO discovery**: runs read-only `orca bot list`, `orca bot item list`, and `orca bot item show`. Never closes, edits, or reassigns items.
- **Bot groups**: reads Orca's local `orchestration.db` in read-only mode to display Orca bot groups and jump to group conversations; never writes to it.
- **Worktree health**: runs read-only `orca worktree ps --since 24h --json` to display active workers and idle worktrees.
- **Replies & proposal dispatch**: sends only explicit user-confirmed replies or dispatched proposals via `orca orchestration send --from plugin:pmo-kanban --type handoff` using safe argument arrays (no shell interpolation).
- **Orca capabilities**: `workspace:read`, `workspace:write`, `agent:read`, `notifications:show`, `storage:own`, `settings:own`.

It makes no network requests and collects no telemetry.

## Develop

```sh
npm ci
ORCA_VERSION=1.4.272 scripts/orca-types.sh .
npm run check
npm test
orca plugin validate . --json
orca plugin inspect . --json
```

`npm install` writes no symlinks (see `.npmrc`), as Orca refuses plugin directories containing symlinks.

## Attribution & License

Derived from [`ablause/orca-bot-inbox`](https://github.com/ablause/orca-bot-inbox) by [ablause](https://github.com/ablause).  
Released under the [MIT License](LICENSE). Bundled Preact, htm, and Lucide icon paths retain their respective licenses in `src/vendor`.

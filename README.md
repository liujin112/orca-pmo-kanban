# PMO Kanban

A multi-bot PMO Kanban & Proposals plugin for [Orca](https://orca.dev), built on top of [`ablause/orca-bot-inbox`](https://github.com/ablause/orca-bot-inbox) (MIT License).

Designed **narrow-sidebar-first** for Orca's right sidebar (300–380 px) with a compact tab bar, a micro health pill, vertical collapsible swimlane accordions, and a dedicated **PMO Proposals** tab — and automatically expands into a full multi-column Kanban & Swimlane Matrix once its frame is 680 px wide, as in a `.pmoboard` tab or on a portrait monitor.

![PMO Kanban board organizing multi-bot items across status columns and workstream swimlanes](assets/cover.png)

## Features

- **Narrow-Sidebar-First Layout + Wide `.pmoboard` Expansion**:
  - **Four tabs** with live counts and controls that wrap in narrow panels.
    - **`Inbox` / `待办`**: fast Needs-you-first triage list (deadlines first, then oldest) with rows that say why an item waits, inline multi-question replies, snooze, and linked PR chips. From 680 px it reads in two columns with every status open.
    - **`Lanes` / `泳道`**:
      - In the narrow sidebar (`< 680 px`): **vertical collapsible swimlane accordion** (`[color dot] Lane Name` + how many items stand in each status) with zero cramped horizontal column scrolling.
      - From 680 px, in the sidebar or a `.pmoboard` custom editor tab: automatically expands into full **Status Columns** (`Needs you` | `In progress` | `Waiting` | `Planned` | optional `Done (7d)`) with a clean toggle to **Swimlane × Status Matrix**. The columns always fit the frame, two side by side below 900 px and four from there.
      - Recent Done goes under the open columns, several items across, and takes the height they leave, so a tall window fills with history. A single board in a landscape window keeps it as a fifth column from 1280 px. **Show more** unfolds the rest. A count such as `30+` means more was finished than is listed.
    - **`PMO` / `提案`**: 3-part executive PMO briefing (**In Progress** mainline status, **Next Steps & Watchlist** dismissible follow-ups, and optional **Dispatchable Tasks** with 4-second undo countdown, immediate **Send now**, **Dismiss / Restore**, prompt preview, and **Open Bot Chat**).
    - **`Work overview` / `工作全景`** shows a compact list in a narrow frame and a collapsible tree in a wide one. Select `overview` as the plugin's default view or save that tab in a `.pmoboard` file.
  - **Micro Health Pill (~24 px)**: single-line live status (`2 active · 1 idle WT` / `在跑 2 · 闲置WT 1`) with click-to-expand worker & idle-worktree drawer, compact `7d` Done toggle, and collapsible bot/search filter strip. Bots that need you come first, then bots with an agent running now, marked by a green dot.
  - **One-Click Wide Board & Detachable Window**: click the expand icon in the top bar (or **`+` → PMO Kanban Board**) to open a full-width `.pmoboard` custom editor tab alongside a collapsible PMO proposals bar — and drag the `.pmoboard` tab into a standalone Orca window whenever you want a dedicated board view.
- **Card Motion**: an item that changes status glides to its new place, finished items fly to **Done** one after another, and the others close the gaps. Only news moves, so a refresh with the same data or a switch of tab or layout stays still. Keys work all the while. A click on a moving card is for that card and never for what it covers, and where a card flew by a moment ago it does nothing. The card button at the top right of the board switches motion off and on, and so does **Settings → Plugins → PMO Kanban → Card motion** (`motion`, on by default). It is always off while your system asks for reduced motion.
- **Orca `>=1.4.300` Sidebar & Rail Integration**:
  - **Instant-Return Kept Panel (`whenHidden: "keep"`)**: preserves scroll position, expanded cards, and unsent drafts across sidebar switches. The board receives worker pushes and, while on screen, also asks once a minute. The overview also refreshes while visible.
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

## Work overview in v0.3.0

Open **Tasks** or the **PMO** badge at the lower left, then choose **Work overview**. Open a `.pmoboard` in the editor and select the same tab to see the tree. Click a bot to fold its workers. Hover over a task or use its chevron to read more. Clicking the task itself opens its workspace when Orca can identify it on the right host.

**Needs your decision** uses the Inbox reply controls, including the four-second undo window. Active-only filtering leaves these questions visible. Green means running, orange needs input, red failed and gray finished. The board labels unknown states separately. Bot defaults and observed agents are distinct. A worker’s model, elapsed time, progress note and turn count can be unavailable. A state timer measures only the current state.

While visible the overview checks for updates every 30 seconds. The worker shares concurrent requests, caches snapshots for 20 seconds and reuses completed dispatch lookups. It reads the authorized roster, environment selectors, workspace agents and bot work lists. Only listed dispatches can trigger a read-only `orchestration worker-show` query. If access is limited, explicit child sessions still appear, and the board marks incomplete coverage. A bot's main chat does not count as a worker. Older hosts, missing workspace identities, truncated pages and ambiguous matches can limit details or prevent opening a workspace.

**Optional Ark Quota** supplies `~/.cache/orca-ark-quota/overview-v1.json` on the machine running the plugin. PMO reads at most 1 MiB, requires a private directory and a mode-0600 file on POSIX, and checks the schema, timestamp, day and time zone. It hides data older than 15 minutes or from another reporting day. The file stays local. No usage data is written to the board document or plugin storage.

The top total comes from Ark. Bot totals already include workers. For a single dispatch, PMO matches the bot UUID and the unique dispatch or session. For a resumed worker, Ark may supply `scope: "worker"` with a stable `workerId` and an optional `originDispatchId`. The current worker shows that day's combined usage once, separate from the task. PMO checks the authorized work list and any available session and dispatch links. Conflicting identities or missing work-list access leave the worker total blank while preserving verified bot totals. Missing values show a dash. Partial counts and estimates are labeled. Cost sorting places unpriced rows last within each group. Today’s turns require an explicit `rounds` counter. Without Ark the task list and decision controls still work.

## Install

Requires Orca `>=1.4.300`. Ark Quota is optional.

To update on a Mac, open **Orca → Settings → Plugins**, find **PMO Kanban** and select **Update** when offered. Git installs that follow version tags pick up `v0.4.2`. A Git install pinned to a specific commit stays pinned. The plugin ID, permissions and existing view settings are unchanged.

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

1. **安装或更新插件**（需 Orca `>=1.4.300`）。在 Mac 上打开 Orca 的「设置 → 插件」，找到 **PMO Kanban**，有更新时点「更新」。使用 Git 版本标签安装的插件可以更新到 `v0.4.2`。锁定到具体提交的安装会保留原版本。首次安装可运行下面的命令。

   ```sh
   orca plugin install liujin112/orca-pmo-kanban
   ```

2. **窄侧边栏优先体验 & Orca `>=1.4.300` 原生集成**：
   - 顶部可切换 **待办 / 泳道 / 提案 / 工作全景**。点右上角的放大按钮打开 `.pmoboard`，再选 **工作全景** 就能看到树。
   - 点 Bot 折叠分组。点任务打开工作区，点右侧箭头看详情。无法核实工作区时，页面会提示你检查连接。
   - 勾选 **只看活跃** 后，**等你决定** 仍会显示。答复后有 4 秒可以撤销。
   - 有 Ark Quota 时，页面会显示今天的用量。Bot 合计已包括它的 Worker。续跑后看「该 Worker 今日合计，含续跑」。这笔数只在当前 Worker 下显示一次。无法确认是同一位 Worker 时，只保留能核实的 Bot 合计。没有数据就显示短横线，费用估算和部分统计会另加说明。
   - **侧栏保活（`whenHidden: "keep"`）**：切换侧栏标签页时保留滚动位置、展开卡片与草稿。看板显示在屏幕上时每分钟主动更新一次，工作全景只在可见时每 30 秒刷新一次。
   - **左下角状态栏 & 左侧 `Tasks` 快捷入口**：`PMO` 计数徽章位于状态栏左下角（`alignment: "left"`），点击左侧栏 **Tasks** 即可直达 PMO 看板（可在插件设置中关闭 `interceptTasksView` 恢复 Orca 原生 Tasks 视图）。
   - **微健康状态胶囊**：单行显示 `在跑 N · 闲置WT M`，点击展开运行中 Agent 与空闲工作树列表；同行一键开关 `7天完成` 与筛选栏。筛选栏里等你处理的 Bot 排最前，其次是正在运行的 Bot（带绿点）。
   - **泳道视图跟随实际宽度**：窄于 680 px 时是垂直可折叠泳道手风琴，每条泳道写明各状态的数量；达到 680 px（侧栏或 `.pmoboard` 标签页，包括独立竖屏）时自动切换为完整 **状态列** / **泳道矩阵** 看板，各列始终放得下，无需横向拖动。
   - **卡片动效**：事项换状态时，卡片会滑到新位置；完成的依次飞进「已完成」，其余卡片补上空位。只有数据真的变了才会动，刷新、切换标签页或布局时画面不动。键盘一直可用。点移动中的卡片，点到的就是这张卡片，不会点到它盖住的内容；卡片刚飞过的位置，那一下点击不会触发任何操作。点看板右上角的卡片图标可以关闭或开启，也可以在「设置 → 插件 → PMO Kanban → Card motion」里改，默认开启。系统设置了「减少动态效果」时不会播放。
   - **近期完成**：排在未完成事项下方，按剩余高度多列铺开，点「展开其余 N 项」看全部；宽度达到 1280 px 的横屏单板放在最右一列。数量写成 `30+` 表示完成的比列出的多。
3. **PMO 任务提案协议**：
   - 零配置跨主机：任意机器人创建标题以 `[PMO]` 开头的事项，并在评论或描述中附上 ` ```pmo-proposals ` JSON 代码块即可自动发现（跨配对远程服务器无需 SSH）。
   - 支持本地文件：也可在插件设置中配置 `pmoFeedPath`（如 `~/.orca/pmo-board.json`）。
   - 在 **提案** 标签页按 **在干的事怎么样了**、**后续待办 & 可关注**（支持单项消除与恢复）、**可派发后台任务**（空时自动隐藏；支持一键 **派发** 含 4 秒撤回与立即派发、**跳过 / 恢复** 与跳转机器人对话）三段式清晰展示。

## What It Is Allowed to Do

PMO Kanban runs as a `trusted-worker` plugin so its Node worker can invoke the local `orca` CLI and read bot avatars or an optional local PMO feed file from disk:

- **Bot items & PMO discovery**: runs read-only `orca bot list`, `orca bot item list`, and `orca bot item show`. Never closes, edits, or reassigns items.
- **Bot groups**: reads Orca's local `orchestration.db` in read-only mode to display Orca bot groups and jump to group conversations; never writes to it.
- **Overview** reads `bot list`, `environment list`, `worktree ps`, `bot work list`, `orchestration worker-show` and the optional private Ark summary. The workspace button uses `workspace.list` and `workspace.open`.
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

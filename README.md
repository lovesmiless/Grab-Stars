# Grab Stars

> GitHub 热门项目定时监控与可视化平台：**纯静态 Serverless**，由 GitHub Pages 托管前端、GitHub Actions 每 4 小时抓取一次、GitHub REST API 负责鉴权与配置回写。

<p>
  <img src="docs/screenshots/dashboard-hero.png" alt="Grab Stars 总览首页" width="880">
</p>

<p>
  <img src="docs/screenshots/settings-overview.png" alt="Grab Stars 抓取设置页" width="880">
</p>

## 1. 它能做什么

- **首页仪表盘**：当日收录总数、新增 Star、最热语言、最后更新时间四张概览卡；语言/功能分类占比环形图；周期新增 Star Top 10 横向排行榜。
- **项目雷达**：按日期、语言、功能分类组合筛选，关键词实时搜索（支持多个词、也匹配中文分类名），按 Stars / 周期新增 / Forks 排序，渐进加载。
- **按月懒加载**：首屏只请求 `data/manifest.json` 和最新月份分片；同月切换日期直接读内存，跨月才请求目标月份，并缓存结果。
- **受门禁保护的抓取设置**：点击「抓取设置」先进入 Token 门禁；校验仓库写权限并读取 `config/scraper.json` 后才展示细则。Token 只保存在当前页面内存。
- **细分规则**：Stars 或周期新增排序（日/周/月口径）；全局/语言/分类配额；语言白名单/黑名单搜索多选；18 个功能领域多选和权重；Fork/归档/Awesome/模板形态开关；Star、Fork、新增 Star 门槛；关键词与正则黑名单、必含词、加分词。
- **一键覆盖仓库配置**：Contents API 读取最新 SHA 后 PUT；遇 409/422 自动重取 SHA 重试一次；可选立即触发 `update_data.yml`；展示 commit 链接与触发结果。
- **离线兜底**：导出 `scraper.json` 或复制 JSON，内容不包含 Token。
- **三套模板 + 草稿**：全栈开发者默认、AI 专项监控、严格去噪精简；非敏感草稿实时写入 localStorage。
- **现代响应式 UI**：桌面/手机布局，深色/浅色切换，遵循减少动态效果偏好。

> 仓库内置 **演示数据**（见 `manifest.json` 的 `"demo": true`）：54 个真实 GitHub 仓库 × 35 天快照，每日 Star 增量为确定性合成值。上线前请按[第 5 节](#5-上线部署步骤)替换为真实抓取结果。

## 2. 架构

```mermaid
flowchart LR
  Cron["GitHub Actions cron<br/>每 4 小时 + 手动触发"] --> Scraper["scraper.py<br/>Search API + 过滤/配额/合并"]
  Scraper --> Data["data/YYYY-MM.json<br/>data/YYYY-MM_partN.json"]
  Data --> Manifest["data/manifest.json"]
  Data --> Commit["仅在有变化时<br/>commit & push"]
  Commit --> Build["npm run build<br/>Vite 静态产物"]
  Build --> Pages["GitHub Pages"]
  Browser["浏览器<br/>Vue 3 + Tailwind + ECharts"] --> Pages
  Browser -->|"仅内存中的 Fine-grained PAT"| API["GitHub REST API"]
  API --> Config["config/scraper.json"]
  Config --> Scraper
```

- **零服务器成本**：没有后端、数据库或常驻进程；所有动态逻辑由 GitHub Actions 或浏览器直连 GitHub API 完成。
- **静态前端**：Vue 3 + Vite + Tailwind CSS 3 + ECharts 6，产物为 `dist/`。
- **数据**：所有月份分片、索引和演示数据都在仓库 `data/` 下；前端构建时由 Vite 插件复制到 `dist/data/`。
- **真实鉴权**：前端的 Token 门禁只用于防呆；GitHub 服务端才决定某个 Token 能否读取或写入目标仓库。

## 3. 目录结构

```text
.
├─ .github/workflows/update_data.yml   # 每 4 小时抓取、提交数据、构建并部署 Pages
├─ config/
│  ├─ scraper.json                    # 抓取配置（设置页会覆盖它；初始为默认配置）
│  └─ categories.json                 # 18 个功能领域 + 关键词 + 配色（由脚本导出）
├─ data/
│  ├─ manifest.json                   # 轻量全局索引
│  ├─ 2026-11.json                    # 演示月份分片（真实抓取后会按月生成）
│  └─ 2026-12.json
├─ docs/screenshots/                  # README 与 UI 回归使用的截图
├─ public/                            # favicon、robots.txt
├─ scripts/
│  ├─ export_defaults.py              # 从 scraper.py 导出默认配置与分类 JSON
│  ├─ build_demo_data.py              # 重建演示数据（元数据缓存在 demo_repos.json）
│  ├─ e2e-smoke.mjs                   # 浏览器端到端测试（模拟 GitHub API）
│  └─ ui-snapshot.mjs                 # 可选的截图小工具
├─ src/
│  ├─ App.vue / main.js / style.css
│  ├─ components/                     # 首页、图表、项目卡、门禁、设置页等
│  ├─ composables/                    # useDataset、useTheme
│  ├─ config/
│  │  ├─ defaults.json                # 前端不可变默认值（不会被设置页覆盖）
│  │  └─ presets.js                   # 三套一键模板
│  └─ lib/                            # data、github、config、projects、format 等纯逻辑
├─ tests/
│  ├─ test_scraper.py                 # unittest：抓取、过滤、分片、manifest、重试
│  └─ frontend/*.test.js              # Vitest：配置、数据懒加载、GitHub API、筛选、格式化
├─ index.html
├─ package.json / package-lock.json
├─ requirements.txt                   # requests>=2.32,<3
├─ scraper.py                         # 完整抓取脚本（仅依赖 requests）
├─ vite.config.js
├─ tailwind.config.js / postcss.config.js
└─ README.md
```

## 4. 本地运行与测试

前置环境：Python 3.10+（Actions 使用 3.12）、Node.js 20.19+ 或 22.12+（Actions 使用 22）、npm。

```powershell
# 1. Python 依赖
python -m venv .venv
.\.venv\Scripts\Activate.ps1        # macOS / Linux: source .venv/bin/activate
python -m pip install --requirement requirements.txt

# 2. 真实抓取一轮，但绝不写入任何文件
python scraper.py --config config/scraper.json --dry-run

# 3. 前端依赖与本地开发服务
npm ci
npm run dev                          # http://127.0.0.1:5173

# 4. 生产构建 + 用任意静态服务器验证 dist
npm run build
python -m http.server 4173 --bind 127.0.0.1 --directory dist
# 浏览器打开 http://127.0.0.1:4173
```

- `--dry-run` 会真实调用 GitHub Search API（未登录时受共享 IP 的 10 次/分钟配额限制），打印抓取/排除/入选摘要，但**不创建或修改任何文件**。
- 想提高本地 API 配额，可在当前终端设置 `GITHUB_TOKEN` 或 `GH_TOKEN`（不要写进文件）。
- `vite dev` 直接提供仓库根目录的 `data/`；`vite build` 会把 `data/` 镜像进 `dist/data/`。因此**不要把 `data/` 再复制到 `public/`**。
- 本地预览设置页时，Token 门禁的 owner/repo 默认为空（除非用 `VITE_GITHUB_OWNER` 等非敏感变量指定）；在 GitHub Pages 上会自动从 `*.github.io/<repo>` 推断。

### 自动化测试

```powershell
# Python：22 个用例
python -m unittest discover -s tests -p "test_*.py" -v

# 前端：Vitest（40 个用例）
npm test

# 端到端冒烟（先构建，再用 Chrome/Edge 跑真实静态站点；仅模拟 api.github.com）
npm run test:e2e
```

`npm run test:e2e` 使用 `playwright-core` 驱动本机已安装的 Chrome 或 Edge，不需要额外下载浏览器。找不到时可设置 `CHROME_PATH`。它会：

1. 用 Python 静态服务器在私有端口提供 `dist/`；
2. 验证首屏只请求 `manifest.json` + 最新月份、跨月懒加载和缓存、图表、搜索/筛选/排序/加载更多、深浅主题与移动端无横向溢出；
3. 模拟 `api.github.com`：校验 401 门禁、写权限、首次 PUT 返回 409 后自动刷新 SHA 并重试、版本递增、立即触发工作流、缺少 Actions 权限时的降级提示；
4. 验证草稿无 Token、锁定清内存、重新验证后恢复草稿、放弃草稿回载远端、导出/复制 JSON、刷新后重新进入门禁。

### 手动测试清单

- [ ] 首页首屏 Network 只有 `data/manifest.json` 与最新月份文件；选择上月日期才请求旧月份；来回切换不再请求。
- [ ] 环形图在「语言 / 分类」间切换；增长榜显示 Top 10，且新增为 0 时有空状态说明。
- [ ] 搜索、语言、分类、排序可组合；清空/重置恢复默认；加载更多按 8 条递增。
- [ ] 手机宽度（约 360–390px）无横向滚动；顶部导航可用；深/浅色切换立即生效并在刷新后保持。
- [ ] 抓取设置首次显示门禁；错误 Token 停在门禁并提示 401；只读 Token 提示需要 Contents 写权限。
- [ ] 解锁后查看 Application → Local Storage：草稿 JSON 不含 Token；Theme 与 repo-target 可存在；Session Storage 无 Token。
- [ ] 编辑任一规则后约 0.3 秒出现「草稿已自动保存」；锁定后重新验证可恢复草稿；「改用仓库配置/放弃未保存更改」可丢弃。
- [ ] 保存时查看 Network：先 `GET contents/config/scraper.json`，再 `PUT` 带最新 `sha` 与 Base64 内容，`config_version` 在最新远端版本上 +1。
- [ ] 用两个浏览器标签页同时保存：后保存者遇 409/422 后会自动重取 SHA 并重试一次；结果面板显示「已自动处理一次 SHA 冲突」。
- [ ] 有 Actions 写权限时触发后显示 Actions 链接；没有该权限时仍提示配置已保存，并说明触发失败原因及手动运行入口。
- [ ] 导出/复制得到的 JSON 可被 `python scraper.py --config <导出文件> --dry-run` 读取，且不含 Token。

## 5. 上线部署步骤

### 5.1 建立仓库并开启 Actions 写权限

1. 将本项目 push 到公开 GitHub 仓库的默认分支（通常是 `main`）；确保默认分支名与设置页 Branch 的默认值一致。
2. 打开 **Settings → Actions → General → Workflow permissions**，选择 **Read and write permissions** 并保存（工作流自身也声明了最小化的 `contents: write`、`pages: write`、`id-token: write`）。
3. 若仓库或组织策略禁止工作流创建提交，需要由管理员放行 `GITHUB_TOKEN`；本项目不需要额外 PAT Secret。

### 5.2 开启 GitHub Pages（GitHub Actions 源）

1. 打开 **Settings → Pages → Build and deployment**。
2. **Source** 选择 **GitHub Actions**（不要选 “Deploy from a branch”，否则不会使用 Vite 产物）。
3. 前往 **Actions → Update GitHub data and deploy Pages → Run workflow**，选择 `main` 并运行。
4. 工作流完成后，`github-pages` 环境会给出站点 URL，形如 `https://<owner>.github.io/<repo>/`。资源与数据请求全部使用相对路径，因此项目子路径部署无需改动 `base`。

工作流会依次执行：Checkout → Python 3.12 + 依赖 → 抓取（最多 3 次尝试，间隔 20/40 秒）→ 仅在 `data/` 有差异时 commit 并 pull --rebase / push（最多 3 次）→ Node 22 + `npm ci` → `npm run build` → 上传 Pages artifact → 部署。

> **公开仓库定时任务提醒**：GitHub 可能在长期无仓库活动后暂停定时工作流。`workflow_dispatch` 手动入口始终保留；在 Actions 页面可重新启用计划。`cron: '0 */4 * * *'` 使用 UTC。

### 5.3 用真实数据替换演示数据

演示数据标记为 `"demo": true`，首页会显示「演示数据」徽标。正式上线时选一种方式：

```powershell
# 推荐：本地清空旧数据集并重新抓取（先设置 GITHUB_TOKEN 可避免匿名配额）
$env:GITHUB_TOKEN = "<your-token>"       # 仅当前终端环境变量，不要提交
python scraper.py --config config/scraper.json --fresh

# 检查并提交新的 data/
git status --short data
git add data
git commit -m "chore(data): replace demo dataset with production snapshots"
git push
```

然后到 Actions 手动运行一次工作流完成 Pages 部署。也可以直接在本地删除 `data/` 下所有 `YYYY-MM*.json` 和 `manifest.json` 后，按工作流同样的命令抓取。

- `--fresh` 会忽略已有历史并删除不在新数据集中的旧分片；新清单的 `demo` 为 `false`。
- 第一轮真实抓取没有任何历史基线，`today_stars` 为 0；从第二轮（同日稍后或下一周期）开始，周期新增才有意义。默认按 Stars 排序不受影响。
- 如果使用模板的 **AI 专项监控**（按周新增排序）或「最低新增 Star」门槛，建议先积累至少 7 天的历史，或接受前几轮新增为 0 的过渡状态。

### 5.4 替换/重置默认配置（维护者）

`config/scraper.json` 是**运行时可被设置页覆盖**的文件；前端预设和 schema 默认值则来自不可变的 `src/config/defaults.json`。后端默认值、分类关键词和前端默认值只有一个维护入口：`scraper.py` 里的 `BUILTIN_CATEGORIES` 与 `DEFAULT_CONFIG`。

```powershell
python scripts/export_defaults.py                  # 更新 categories.json 与 src/config/defaults.json，保留线上 scraper.json
python scripts/export_defaults.py --reset-config   # 仅想彻底重置仓库配置时使用（会覆盖线上设置）
```

> 设置页保存后，`config/scraper.json` 会变化，这是预期行为；**不要**为了同步默认值而重新运行会覆盖它的命令。

## 6. 默认配置与字段说明

默认配置在 [`config/scraper.json`](config/scraper.json)（初始默认，设置页保存后会变）。`config/scraper.json` 不存在时，`scraper.py` 回退 `DEFAULT_CONFIG` 并按 Stars 抓取。

顶层结构：

| 字段 | 含义 |
| --- | --- |
| `schema_version` | 当前为 1 |
| `config_version` | 设置页每次保存基于最新远端版本 +1；写入 `manifest.json` 便于确认线上规则版本 |
| `meta` | 展示名称、说明、可选 `updated_at`；保存时由前端写入 |
| `fetch` | 抓取规模、语言/分类、形态、质量与关键词规则 |
| `storage` | 分片阈值（MB）和在线保留月数 |

### `fetch` 关键字段

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `rank_by` | `"stars"` | `stars` 或 `trending_stars`（周期新增） |
| `trending_period` | `"day"` | `day` / `week` / `month` → 1 / 7 / 30 天口径 |
| `global_limit` | `50` | 每轮入选数量上限（1–500） |
| `per_language_limit` / `per_category_limit` | `15` / `12` | 防单一语言/分类霸榜 |
| `max_candidates` / `max_pages` | `600` / `6` | GitHub Search 候选池规模；Search API 最多返回 1000 条 |
| `created_within_days` / `pushed_within_days` | `0` / `0` | 按创建/最近活跃过滤；0 表示不限 |
| `language_mode` | `"all"` | `all` / `whitelist` / `blacklist`；后两者使用 `languages` 数组（大小写不敏感比较） |
| `categories` | 18 项全部启用、权重 1.0 | 每项 `{id, enabled, weight}`；至少启用一个；权重 0.1–100 |
| `include_forks` 等 4 个开关 | 全部 `false` | 是否放行 Fork、归档、Awesome/书单/教程、模板/脚手架 |
| `min_stars` / `min_forks` / `min_today_stars` | `500` / `0` / `0` | 质量门槛 |
| `require_description` | `true` | 过滤无简介仓库 |
| `keyword_blocklist` | `interview, leetcode, roadmap, cheatsheet, awesome-` | 不区分大小写的子串/关键词黑名单（名称、简介、标签）；逗号或换行分隔 |
| `keyword_blocklist_regex` | `[]` | 每项一条正则，不区分大小写；需同时兼容 Python 与 JavaScript 的常见语法 |
| `keyword_allowlist` | `[]` | 非空时项目须至少命中一个（子串匹配，不区分大小写）；留空表示不要求 |
| `keyword_boost` / `keyword_boost_weight` | `[]` / `0` | 命中的不同加分词会进入排序得分；0% 时无影响 |
| `storage.shard_threshold_mb` | `5` | 单分片目标体积；允许 0.1–90 MB |
| `storage.retention_months` | `24` | 在线保留最近 N 个月；0 表示不自动清理 |

分类的名称、分组、配色和关键词在 [`config/categories.json`](config/categories.json)（由 `scraper.py` 的 `BUILTIN_CATEGORIES` 导出）。分类为**关键词启发式判定**：项目名称、简介、topics 命中得分最高的已启用分类；同分时取定义顺序靠前者；未命中任何已启用分类则跳过。

### 排序、权重与配额

```text
候选归一化文本 = 小写(owner/repo + description + topics)
  ├─ 去掉连字符/下划线后再做短语匹配（vector-database ≡ vector database）
  ├─ 每条关键词出现 1–2 次计分；3 个词以上的短语有额外权重
  └─ 只考虑 enabled 的分类

排序得分 = 主维度数值 × 分类权重 × (1 + 命中的不同加分词数 × keyword_boost_weight / 100)
主维度数值 = stars（rank_by=stars）或 today_stars（rank_by=trending_stars）
```

- 默认所有分类权重为 1、`keyword_boost_weight=0`，此时排序严格等价于 Stars（或周期新增）降序；同分依次比较 Stars、新增、名称。
- 按得分降序遍历，同时应用全局、每语言、每分类配额；超出配额的候选跳过。
- `today_stars` 表示**所选周期的新增 Star**，不只是“今天”。UI 会按 `manifest.ranking.trending_period` 动态显示「今日/本周/本月新增」。
- 关键词黑名单/必含词使用**原始文本子串匹配**（不要求词边界，`awesome-` 这类前缀可直接生效）；分类关键词使用词边界匹配。

### 周期新增 Star 的计算

GitHub 没有公开的 Trending API，本项目的 `today_stars` 来自 `data/` 的历史快照：

1. 只使用 `date < 今天` 的快照作基线；同日多次运行不会把几小时前的当天数据当作“日基线”。
2. 日榜/周榜/月榜目标日期分别为 `今天 - 1/7/30 天`。优先取**不晚于目标日期的最新快照**。
3. 若历史短于窗口，则把最早一份早于今天的快照按实际天数线性折算到窗口长度（例如仅有 2 天历史时估算 7 天增量）。
4. 完全没有历史时新增为 0；净减少按 0 处理；月榜按 30 天滚动口径。
5. 首次上线、`--fresh`、新入库仓库或长时间停跑后，上述估算会偏保守/存在误差；摘要和 README 均不把它描述为 GitHub 官方 Trending 数值。

### 离线兜底

设置页右下的「导出 scraper.json」「复制 JSON」都基于当前表单经 `normalizeConfig` 归一化后的内容，**永远不会包含 Token**。导出的文件可以直接作为 `--config` 的输入。草稿保存在 `localStorage` 的 `grabstars:draft:v1:<owner>/<repo>@<branch>`，只含归一化配置与保存时间。

## 7. `scraper.py` 执行链路

```powershell
python scraper.py --config config/scraper.json
python scraper.py --config config/scraper.json --dry-run
python scraper.py --config config/scraper.json --fresh
python scraper.py --config config/scraper.json --data-dir ./data --date 2026-12-25
```

1. 读取配置并校验；缺失的配置文件回退内置默认值，非法值直接报错退出，不会带着坏规则继续写库。
2. 使用 GitHub Search REST API 获取候选：`GET /search/repositories`，按 `stars` 降序、每页 100、`max_pages` 与 `max_candidates` 截断；查询级使用 `stars:>=`、可选 `forks:>=`、`created:>=`、`pushed:>=`、单语言白名单的 `language:"..."`。
3. 请求带明确 `User-Agent`、20 秒超时；429/限流 403/5xx/网络异常做指数退避重试（最多 4 次，尊重 `Retry-After` / `X-RateLimit-Reset`，单次封顶 60 秒）；401/非限流 403/404 等立即失败并给出可读错误。
4. 对每个候选取字段、判定形态、执行语言/质量/关键词过滤、做关键词分类并计算周期新增。
5. 按权重公式排序，应用全局、语言、分类配额。
6. 读取已有数据作为历史和当天合并基线。同日按 `(date, url)` 去重合并，**只刷新** `stars`、`forks`、`today_stars`、`pushed_at`、`updated_at` 等动态字段，保留首次写入的静态“名片”信息。
7. 写入当月分片（原子替换），按 `storage.retention_months` 清理旧月份并重建 `data/manifest.json`；若没有任何变化或选中 0 条，不会制造空提交。
8. `--fresh` 会忽略旧数据与历史，并在完成后删除不在新数据集里的旧分片。

抓取项目字段（“项目名片”）：

```json
{
  "name": "owner/repo",
  "url": "https://github.com/owner/repo",
  "description": "…",
  "language": "Python",
  "category": "rag_vector",
  "tags": ["rag", "vector-database"],
  "stars": 12345,
  "forks": 678,
  "today_stars": 45,
  "archived": false,
  "is_fork": false,
  "pushed_at": "2026-12-25T08:00:00Z",
  "date": "2026-12-25",
  "updated_at": "2026-12-25T12:00:00Z"
}
```

**已知边界**：GitHub Search 最多返回 1000 条，候选池按 Stars 排序而非全网增量；`trending_stars` 是在这个高 Star 候选池内按周期增量重排，不等价于 GitHub 官方 Trending 全站榜。分类是基于关键词的启发式，不等价于人工标注。

## 8. 数据格式、分片与体积兜底

### 月度分片

单分片不超过阈值时：`data/YYYY-MM.json`；超过阈值时为 `data/YYYY-MM_part1.json`、`YYYY-MM_part2.json`……（`partN` 从 1 开始）。分片可以切开同一天，前端按月份取回所有 part 后合并日期数组并按 URL 去重。

```json
{
  "version": 1,
  "month": "2026-12",
  "part": 1,
  "parts": 2,
  "updated_at": "2026-12-25T12:00:00Z",
  "days": {
    "2026-12-25": [
      { "name": "owner/repo", "url": "https://github.com/owner/repo", "…": "…" }
    ]
  }
}
```

- 分片阈值由 `storage.shard_threshold_mb` 控制，默认 5 MB，硬上限 90 MB；单个项目记录极端巨大时会在日志中警告，若单个项目就接近阈值无法继续拆分。
- 写入采用临时文件 + `os.replace` 原子替换；重写某月后会删除该月份不再使用的旧 `_partN` 文件，避免残留 part 被重复读取。
- 独立分片超过 95 MB 时抛错停止，绝不接近 GitHub 100 MB 单文件红线。
- 最终在线 shard 总大小超过 1 GiB 时停止并报错，提示降低保留月数或迁出旧月份。

### 全局索引 `data/manifest.json`

```json
{
  "schema_version": 1,
  "updated_at": "2026-12-25T12:00:00Z",
  "config_version": 3,
  "ranking": { "rank_by": "stars", "trending_period": "day" },
  "available_months": ["2026-12", "2026-11"],
  "available_dates": ["2026-11-21", "…", "2026-12-25"],
  "months": {
    "2026-12": {
      "files": ["data/2026-12.json"],
      "dates": ["2026-12-01", "…", "2026-12-25"],
      "project_count": 1350,
      "last_updated": "2026-12-25T12:00:00Z",
      "size_bytes": 665896
    }
  },
  "latest": {
    "date": "2026-12-25",
    "month": "2026-12",
    "count": 54,
    "today_stars": 10993,
    "top_language": "Python",
    "last_updated": "2026-12-25T12:00:00Z"
  },
  "demo": false,
  "retention_months": 24,
  "shard_threshold_mb": 5.0,
  "total_size_bytes": 932284
}
```

`latest`、`ranking` 等只是元信息，首页在加载最新月份后会用实际分片重新计算当日概览与图表。

### 归档预留

`storage.retention_months` 控制只保留最近 N 个月在线热数据。超出保留期的分片会在重建 manifest 时从 `data/` 删除并记录日志。自动上传 GitHub Releases 不包含在当前脚本里（需要额外的 `contents: write` Release 逻辑）；如需长期归档，请在缩短保留期前把旧分片手工附加到 Release，或扩展 `finalize_manifest` 的清理钩子。`--fresh` 与 `retention_months` 都可能删除旧数据，请先备份。

## 9. Fine-grained PAT 最小权限配置

1. 打开 GitHub **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**，或直接访问 <https://github.com/settings/personal-access-tokens/new>。
2. **Resource owner**：选择拥有该仓库的账号（组织仓库需该组织允许并可能要求审批）。
3. **Repository access**：选择 **Only select repositories**，只勾选本项目仓库。
4. **Repository permissions**：
   - **Contents: Read and write** — 必需。用于读取/覆盖 `config/scraper.json`（Metadata 会自动获得只读权限）。
   - **Actions: Read and write** — 可选。只有需要「保存后立即触发抓取」时才添加。
   - 不需要 Administration、Pages、Workflows、Secrets 等权限。
5. 设置合理过期时间，生成并复制 Token。只粘贴到门禁密码框，**不要**写入源码、README、`.env`、Actions Secret（工作流不需要它）或任何 `VITE_*` 变量。
6. 在设置页填写 `owner`、`repo`、`branch`（通常 `main`）和 Token，点击「验证并进入」。

权限与常见错误：

| 现象 | 原因与处理 |
| --- | --- |
| 401 | Token 错误、过期、复制不完整，或误用了其他类型 Token；重新生成 Fine-grained PAT |
| 403 且提示需要 Contents | Token 没有该仓库的 Contents 写权限，或组织 SSO 未授权、仓库规则限制 |
| 403 且提示限流 | GitHub API 临时限流，稍等再试 |
| 403 且提示没有写入权限（`no-write`） | Token 能读仓库但 `permissions.push` 为 false → 补 Contents: Read and write |
| 404 仓库 | owner/repo 写错，或 Token 的 Repository access 未包含该仓库 |
| 404 config/scraper.json | 分支名不对、分支上还没有该文件，或路径被改 |
| 保存时 409/422 | 前端自动重取最新 SHA 再试一次；若仍失败，说明有并发改动或分支保护拦截，再点一次保存 |
| 保存成功但触发 403/404 | PAT 缺 Actions: Read and write，或 `update_data.yml` 不在默认分支；配置已保存，可到 Actions 页手动运行 |
| 组织仓库访问被拒 | 组织可能要求管理员批准 Fine-grained PAT 或启用 SAML SSO |

> **关于分支保护**：若 `main` 禁止直接推送（要求 PR / 必需检查），Contents API 的提交会失败。可改用允许直接提交的分支作为设置目标，或由管理员为该 Token 配置绕过规则。工作流的 `git push` 也同样受保护规则约束。

## 10. 安全与隐私边界

- 源码、JSON 配置、前端 bundle 和 `VITE_*` 中**没有任何真实 GitHub Token**。只有工作流运行时由 GitHub 注入 `secrets.GITHUB_TOKEN` 给 `scraper.py` 环境变量；前端 Token 由用户输入。
- PAT 只存在于设置页组件的内存 `ref` 和 API 请求的 `Authorization` 头中；不使用 Cookie，不写入 localStorage / sessionStorage / URL / 日志 / 导出内容。刷新页面、关闭标签页或点「清除凭据并锁定」后内存凭据消失。
- 草稿只含非敏感规则；`normalizeConfig` 采用白名单合并，会丢弃任何未知字段（包括误传的 `token`）。
- 前端门禁**不是**安全边界：GitHub 服务端始终校验 Token 的仓库范围与权限；绕过 UI 直接调用保存接口而缺少有效 `Authorization` 仍会得到 401/403。
- 页面不加载第三方脚本、字体或追踪器；字体已打进静态产物。外部链接使用 `rel="noopener noreferrer"`，数据文件路径在读取前按 `data/YYYY-MM[_partN].json` 严格校验，避免路径穿越。
- 上游仓库的 `description` 等文本由 Vue 默认转义渲染；ECharts tooltip 使用 `renderMode: 'richText'`（Canvas 文本），不作为 HTML 注入。
- 这是公开数据仪表盘：仓库与 Actions 日志可公开看到抓取结果；不要把私有仓库信息或内部 Token 放进这个公开仓库。

## 11. 常见问题

**为什么首屏还没有图表？** 先确认 `data/manifest.json` 与最新月份分片已部署，且通过 HTTP(S) 访问而不是直接双击 `index.html`（`file://` 下 fetch 会被浏览器拦截）。

**为什么今日新增是 0？** 没有更早的历史快照就无法计算增量。等下一次成功抓取（或先导入几天的数据）；默认 Stars 排序和收录数仍正常。

**为什么保存后首页没立刻变化？** 设置页只覆盖 `config/scraper.json`；要等下一次定时抓取（或打开“保存后立即触发抓取”/手动运行 Actions）后，`data/` 才会更新并触发 Pages 重新部署。

**可以部署到自定义域名或根路径吗？** 可以。Vite 使用 `base: './'`，所有资源与 `data/` 请求均为相对路径；只需把 Pages 自定义域名指向同一构建产物。

**如何重建演示数据？** `python scripts/build_demo_data.py` 使用缓存的 `scripts/demo_repos.json` 重建；加 `--refresh` 会重新通过 GitHub Search 获取这 54 个仓库的元数据（受匿名配额限制）。该脚本会清空 `data/` 中旧的生成分片和 manifest，请只用于演示环境。

**`--fresh` 会保留配置吗？** 会。它只影响 `data/`，不修改 `config/scraper.json`。

**本地抓取一直遇到 403 限流？** 未认证 Search API 为 10 次/分钟且按 IP 共享；设置当前终端的 `GITHUB_TOKEN`（一个只读公开仓库的 Token 即可）会获得更高配额。

## 12. License

MIT。详见 [`LICENSE`](LICENSE)。

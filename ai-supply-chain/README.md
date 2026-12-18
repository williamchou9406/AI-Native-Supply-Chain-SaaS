# AI Native 供应链管理系统

## 产品定位

**AI Native 供应链管理系统**是一套通用的「供应链 + 门店」智能操作系统。不限于大型超市或仓储式零售——凡是需要管理「货在仓库/门店/在途之间流动、由人按权限确认调货」的场景都适用：4S 店（整车/配件跨店调拨）、餐饮连锁（中央厨房→门店食材补货、效期管理）、洗衣店（耗材补货）、便利店/药店/生鲜店等各类连锁门店。

核心价值：把「人找数据、人工跨系统调货」变成「AI 主动发现问题 → 带方案找有权者确认 → 执行调货 → 物流追踪 → 到店闭环」。

**Agent 定位：主动型贴身助理。** 登录后 Agent 不等用户点击，而是先主动巡检，把权限内的问题、风险、待办与关键变化整理成**任务卡清单**。首页按三层组织：① 身份与权限（角色、数据边界、权限凭证）；② Agent 层（拟人化问候、任务卡、文字/语音输入，语气风格可在系统设置中切换）；③ 洞察层（Top10 预测卡，给出观测信号、趋势预测和建议，点击即让 Agent 给出解决方案）。刷新只恢复当前页与会话，不回退登录页。

**最高优先级：权限收口。** 所有展示、问答、任务卡和预测卡都经过后端 `scopeService` 解析的数据边界过滤；金额数据无权限不下发，跨范围预警详情与方案直接拒绝。Agent 在权限范围内拥有最高操作权，但**任何写操作都必须经人工确认**后才执行：点击卡片只启动分析、生成方案与进度计划，授权节点单独呈现，人工节点不伪装自动完成。

> Demo 中的乳品/生鲜数据仅是一种演示业态，不代表产品边界。

## 当前阶段：真实后端 + MVP 核心闭环（第二阶段）

第一阶段完成单文件原型→React 工程化保真迁移；第二阶段已接入**真实后端 API、真实数据库、JWT 权限、AI Mock 服务**，前端已切换到真实 API。

### P1-A 数据底座：F0–F5 统一录入管线（已完成第一片）

- 录入类型对齐 PRD V2.0 第 14 章：`F0 location / F1 product / F2 inventory / F3 sales / F4 inbound / F5 receipt`，表单与 T0–T5 Excel 模板共用后端同一「映射 → 校验 → 标准对象」管线（`apps/api/src/modules/ingest/`）。
- Excel 整批校验：表头/列顺序固定；任一行有错 → 返回行号/字段/原因清单，**整批 0 行入库**，修正后整批重传；同一文件按内容哈希幂等提示原批次号。
- 业务键幂等（快照日期+位置+SKU+批次 / 销售日期+门店+SKU+记录类型 / 单据号 / 收货单号 / 位置编码 / 内部SKU 等）；覆盖需显式 `overwrite` 并保留版本与操作人；原始行与文件留存，可回溯原始值 → 标准值。
- F5 应收≠实收自动生成待复核收货异常，仅 `系统管理员/城市经理/仓库主管/供应链计划` 且数据范围匹配者可复核关闭并写审计。
- 兼容旧类型别名（`inventory_snapshot→inventory`、`sales_daily→sales`、`shipping_receiving→inbound`），但旧路径不再直接写原始字符串，统一走同一管线。

### P1-B/C 沙箱映射层、连接器与同步/复核

- **防腐层**：`raw_records` 保存厂商原始载荷 → 字段映射（transform：direct/number/date/constant）→ 值字典映射（枚举/单位状态）→ 内外 ID 绑定（`external_id_bindings`）→ F0–F5 标准对象，来源标记 `connector`。
- **可替换厂商**：内置沙箱配置 `wms-a` / `wms-b` / `pos-a` / `tms-a`（同一标准对象可由不同厂商配置接入，核心管线不改）；未知厂商可自定义字段/值映射；映射支持版本保存与回滚。
- **连接器**：`/api/connectors` 管理（仅系统管理员），连接器事件目前来自 `config.events`（沙箱模拟，不伪造业务数据）；真实系统按同一 `SourceAdapter` 接口接 MCP/API/Webhook/SDK（只读）。
- **同步**：调度器新增 `syncIncremental`（默认 `* * * * *`，游标 + event ID 幂等）与 `fullRecheck`（默认 `0 1 * * *`，全量同步 + 全量复核）；可用 `SYNC_INCREMENTAL_CRON` / `FULL_RECHECK_CRON` 配置。
- **全量复核**：对比标准对象快照与上次基线，差异（新增/变更/遗漏）只写入 `data_recheck_diffs` 待人工确认/驳回（不自动覆盖），全程审计。

### P2 用户权限收口（统一执行层）

- `scopeService.resolveScope` 现在同时产出 **位置范围 + 品类范围（`categoryScope`）+ 敏感字段范围（`fieldScope`）**；登录/鉴权上下文聚合角色权限、节点赋权与场景授权，未显式配置时回退角色默认授权。
- **字段级脱敏**：`apps/api/src/modules/auth/fieldMasking.ts` 递归裁剪未授权敏感字段（`purchase_cost` / `supplier_quote` / `contract_price` / `metric_definition` / `driver_phone`）；`/api/catalog` 等出口按角色裁剪：店长不可见成本/报价/合同价，城市经理仅可见成本，管理员可见全部。
- **品类范围**：角色权限配置与组织节点支持 `categoryScope`（留空不限）；目录、规划与 Excel 导出均按品类范围过滤。前端组织架构「按角色分配」新增品类范围输入。
- **审计留存**：新增每日 `auditRetention` 任务清理 90 天前审计记录（`AUDIT_RETENTION_DAYS` 可配）。

### P3 Agent（当前保持 Mock 模式）

- 模型接入暂缓，继续使用 `AI_MODE=mock` 与现有确定性规则/模拟意图路由；权限收口后 Agent 上下文继承同一 `resolveScope`（位置/品类/字段范围）。

### P4 人-场-货：10 业态模拟数据 + 节假日时段依据 + 场景作战计划

- **模拟数据**：`apps/api/src/modules/planning/simulationSeed.ts` 幂等初始化 **10 个连锁业态** —— 商超便利 / 餐饮连锁 / 医药健康 / 汽车门店 / 洗衣连锁 / 服饰鞋帽 / 美妆个护 / 3C 数码 / 母婴宠物 / 家居建材；每个业态含 3 个场地（2 门店 + 1 仓）、6 个 SKU、批次效期、18+ 库存快照、14 天销售事实、在途/采购单、收货（含短收待复核）、运单（含延误/温控超限与 24 种商品多商品运单），统一 `source=simulated`、`synthetic=1`。
- **依据泛化为节假日时段**（不绑定具体节日名称）：`节前备货期 / 节假日高峰 / 节后回归期`（`apps/api/src/modules/planning/context.ts`），风险与需求预测公式综合「实时库存/销售/效期/运单 + 业态业务需求 + 节假日时段系数」；营业窗口仅用于人员排班细化。
- **确定性规划服务**：`planningService.ts` 输出 `人（排班与峰值人力）/ 场（负载与动线）/ 货（需求预测、缺口、覆盖天数、临期）/ 物流 / 风险预警 / 建议方案（推荐 + 备选，草稿待人工确认）`；继承数据/品类权限。
- **场景日历与场景概率**：`sceneCalendar.ts` 提供 12 个月 + 常态场景分组、2026–2028 农历节日日期与临近节假日；`GET /api/playbook/calendar`；规划概览根据「场景 × 业态 × 节假日时段」、行业标准参数或用户历史参数（`planning_param_profiles`，`GET/PUT /api/planning/params`）及实时态势计算场景概率与因子。
- **作战计划**：优先最佳方案 + 备选方案，包含人/场/货当前值、目标、缺口、调配准备与解决步骤，任务清单，置信度/可行度/风险与可编辑关键参数；前端 `planMath.ts` 实时重算并按冒泡排序重排最佳方案，支持保存为我的参数与交由 Agent 执行。
- **数据源收敛**：业务数据不再提供人工表单 / 电子表格导入或标准数据导出；首批全量数据由系统自动生成（管理员可在设置页确认后重新生成），后续数据只来自第三方系统对接。

### 前端体验优化（阶段 0/1 + 批次 A–F + 阶段 4）

- **共享 UI 层**：`src/styles/ui.css` + `src/components/ui/`（`LoadingState`/`ErrorState`/`EmptyState`/`Skeleton`/`Notice`/`SegmentedTabs`/`Dialog`），统一加载/空/错/提示状态、焦点样式与弹窗焦点陷阱；页面统一接入并可重试。
- **数据层**：`useCatalog` 改 TanStack Query 缓存去重；`useIssues` 不再静默回退 mock；全站登录/注册、数据录入等表单补 `htmlFor/id`、aria 语义。
- **页面改造**：移动端顶栏折叠菜单与 375 适配；系统设置分区导航与真实连接器状态说明；数据录入 F0–F5 标签页/字段标签/提交与导入忙碌态；数据底座映射/原始记录折叠；预案页分区导航、风险级别筛选、方案对比分组、货品表横向滚动；组织架构弹窗/抽屉统一 `useDialogA11y`；效期页接入 `/api/reports/expiry` 真实临期批次清单；经营洞察页接入财务概览与预测洞察卡；Agent 运维页状态/空态/错误态完善。
- **性能**：路由级懒加载（首屏仅登录/首页）；3D 数字人（three/R3F/drei）与 xlsx 按需加载；入口 JS 从 484KB(gzip 166KB) 降至 95KB(gzip 34KB)，`three-vendor`/`xlsx` 为独立懒加载 chunk。
- **测试**：E2E 覆盖全部 11 页截图、移动端 375 无横向溢出、登录表单标签/键盘操作、预案筛选与分区导航、组织弹窗 dialog/Escape；`e2e/responsive-a11y.spec.ts` 新增。

### 已知问题修复（8 项）

1. **登录页布局**：版权栏改为独立 grid 行，右侧表单区独立滚动；短屏（≤760px 高）紧凑排版，版权栏不再遮挡登录表单与 SSO 入口。
2. **首页人工节点顾问式确认**：`manual_required` 步骤不再要求跳转页面，改为对话内「待你确认」卡片，直接展示建议/当前值/依据，支持「确认通过，Agent 继续」或「调整方案参数」内联提交；后端 `[plan-step]` 指令更新 `agent_plans` 并汇报结果（所有生成方案的路径均持久化）。
3. **场景标签按月分组去重**：`sceneGroups` 按 1–12 月 + 常年排序；移除重复/泛化项（跨年合并至元旦、移除通用「节假日」），旧偏好自动去重过滤；前端双列月份标签。
4. **场景预案版面重排**：顺序调整为「场景概览 → 人-场-货规划（助理汇报 + 优先建议前 3 项 + 可展开其余风险/明细/时段策略）→ 业态快照卡」；顶部业态与规划面板业态联动，仅展示已接入模拟数据的 3 个业态；默认只展示前 3 项高优方案避免页面冗长。
5. **权限卡片重设计**：删除副标题；全局 tokens 风格矩阵（已授权/未授权 + 敏感锁标识 + 图例），新增「财务指标」权限模块（`finance.view/manage/export/approve`，六模块 × 四动作 = 24 项）；财务权限纳入金额权限判定，角色默认授权与拖拽赋权默认码同步更新。
6. **OA 授权中心**：连接器顺序固定为「飞书 → 钉钉 → 企业微信 → 其他 OA / OSS」；「发起授权」改为就地弹窗三步进度 + 真实接入步骤 + 模拟回调/重试/重置闭环；后台数据静默刷新，不再因刷新回到页面顶部或丢失弹窗现场。
7. **组织同步精简**：移除难以理解的外部角色→本系统权限映射表单，改为「组织同步怎么用」说明、连接状态提示与快照统计；统一说明权限在权限矩阵/批量导入中配置。
8. **批量导入导出易用性重设计**：模板（含填写说明与权限清单/账号清单）→ 上传校验预览（错误行号与原因、阻止错误批次）→ 确认导入/应用；组织清单支持权限名称/编码解析与角色默认权限兜底、整批原子写入、导出可直接回导；角色权限矩阵支持下载当前矩阵、预览差异、校验并覆盖应用（旧凭证失效）。

### 内容页排版优化（不改配色 · 不动首页/登录页）

- **作用范围**：新增 `src/styles/content-layout.css`，通过 [App.tsx](src/App.tsx) 为首页之外的页面添加 `.content-screen` 作用域；首页与登录页完全不参与，既有紫色主调与人/场/货配色保持不变。
- **场景预案**：收紧页头与标签区间距；风险方案卡改为「风险研判（左）+ 推荐方案（右）」双栏阅读结构，缩短行宽、提高 12–12.5px 正文行高与步骤可读性，移动端自动回落单栏；强化助理汇报、建议方案、明细与快照卡的层级节奏。
- **组织架构**：统一角色 / 权限 / 地区带的内边距与字号，权限矩阵列宽与单元格更紧凑，组织图卡片、路径栏、图例与人员池字号提升且人员池加宽至 272px；OA、组织同步、批量导入导出等次级面板同步优化行高与标签字号。
- **其他内容页**：统一 KPI / 表格数字等宽对齐、卡片标题与行距；商品卡改为桌面四列自适应网格并压缩卡片内空白；场地、物流、设置、效期、洞察、运维页同步应用排版规范。

### 内容页改版（场景预案 / 组织架构 / 场地 / 商品 / 物流 / 设置）

- **统一卡片与共享组件**：`src/styles/redesign.css` + `SectionCard` / `BoardKpis` / `Pagination` / `ListToolbar`（搜索、多选、工具栏）；所有内容页沿用现有配色 tokens，首页与登录页不变。
- **场景预案**：1–12 月横向月份栏，点击月份才弹出当月节假日；默认当前月并显示临近下一个节假日；全部 10 业态；场景概率 + 编辑参数实时重算置信度/可行度/风险 + 冒泡排序；人-场-货缺口/调配/步骤与任务清单；删除业态快照卡（关键指标并入概览与作战计划）。
- **组织架构**：权限区改为折叠模块卡（无「模块/动作」列），4 个动作权限以彩色 chip 展示，保留敏感锁、数据维度与管理员新增/隐藏/排序；OA 授权流程限制在卡片内部覆盖层，保留焦点陷阱、Esc 关闭与模拟回调。
- **场地管理**：删除副标题与 L4 标识；场地运行看板 + 可点击 KPI（滚动/弹窗）；`VenueSwitcher` 支持搜索、类型/业务类型筛选与分页（适配 200+ 门店）；`VenueFloorMap` 分区平面图（常温/冷藏/冷冻颜色与图例一致，货架状态/FIFO/键盘），与右侧库位下钻联动（全场 / 分区 / 货架，点击空白或按钮重置）；库存快照分页 + 来源中文化；系统对接卡片仅展示状态并提供跳转「系统设置 - 第三方系统对接」说明。
- **商品管理**：删除副标题、L4 与重复全链路卡；统一库存运行看板（门店/仓库/物流三侧指标可点击联动）；卡片不再整卡跳转，改为明确「查看全链路 / 查看物流」按钮；支持品类多选、场地、状态、关键词筛选、卡片/列表视图切换与分页。
- **物流管理**：删除副标题与 L4；物流运行看板可点击筛选；仅保留物流页的「货的全链路闭环」，默认不突出任一环节，点击后展示口径/回执详情；在途运单分页并与追踪详情等高对齐；状态/术语汉化（done/active/pending、ETA、SKU、TMS 等）；一票多商品以「N 种商品 · M 件」摘要展示，商品明细弹窗支持搜索与分页。
- **系统设置**：删除副标题与顶部跳转 chips；按 5 层组织（数字人助理 / 自定义页面 & 虚拟网址 & OSS 跳转 / 第三方系统对接 / 数据底座 / 页面展示）；补入场地与物流系统对接说明；数字人弹窗在深浅主题下改用显式 surface/text 对比样式。

### 全局 3D 数字人 Agent（本地 3D 栈）
- 使用 `three.js + React Three Fiber + drei` 加载本地 `public/avatars/presets/navigator.glb`，采用 Q 版机甲拟人形象，非写实真人、不接第三方数字人平台。
- 首次点击右下角数字人可进入 DIY 设定；设定完成后点击数字人唤起全局 Agent 抽屉。登录页不渲染悬浮数字人。
- 首页文字输入与悬浮抽屉共用同一个 `agentStore` 会话，消息、方案卡、任务清单与进度同步。
- `three-vrm` 作为人形 Avatar 标准接口预留；当前资产为 GLB，后续放入合规 VRM 并更新 `manifest.json` 即可切换。
- Agent 关键能力：晨报、风险与方案评分、效期与库位建议、节日备战任务清单、一次性授权后逐项执行、SSE 进度、0 点行为记忆与 1:30 全盘分析。
- 边界：不写 WMS/ERP/物流，不接外部平台；写操作必须经确认令牌；无对应写 API 的任务项标记为“待人工处理”。

演示脚本：登录 → 点击数字人完成 DIY → 点击数字人唤起 Agent → 输入“早上好，给我今日晨报” → 选择方案并授权 → 首页文字入口继续提问 → 输入“元旦备战方案”并授权任务清单 → 查看进度 → 管理员在 Agent 运维页手动触发记忆/全盘任务。

## 快速启动（本机零依赖，推荐）

```bash
npm install
npm run dev:all     # 同时启动 API(3001) + 前端(5173)，使用 node:sqlite
```

- 前端：http://localhost:5173
- 后端：http://localhost:3001/health
- 登录：使用预置账号 `admin / Admin@123456` 或 `user / User@123456`，也可注册新账号（详见文末账号体系）

> `node:sqlite` 需 Node 22+（本机已验证 Node 26）。数据文件在项目根目录 `dev.db`。

单独启动：
```bash
npm run api         # 后端（watch 模式）
npm run dev         # 前端
npm run db:seed     # 重新初始化种子数据
```

## Docker 方式（PostgreSQL，贴近生产）

```bash
docker compose up --build
# 前端 http://localhost:8080，API http://localhost:3001
```

Docker 使用 PostgreSQL 15（DB_DRIVER=postgres），表结构由统一 DDL 自动初始化（见 `apps/api/src/db/schema.ts`）。生产环境应由 migration 管理表结构。

## 技术架构

```
React(Vite) ──JWT──> Node(Express) ──> SQLite(本机) / PostgreSQL(生产)
                          │
                          ├── 确定性计算（规则基线，产数值）
                          ├── AI Mock（DeepSeek Flash 接口预留）──> 带来源的回答
                          └── 审计日志（90 天）
```

- **前端**：React + TypeScript + Vite + Tailwind，Zustand 管 UI 状态，feature flag `VITE_DATA_MODE=api` 切换真实/mock 数据。
- **后端**：Node.js + TypeScript + Express，统一响应信封 `ApiEnvelope`， helmet + CORS + 结构化日志（敏感字段脱敏）。
- **数据库**：`node:sqlite`（本机零依赖）/`pg`（生产 PostgreSQL），统一 `DbAdapter` 接口，表结构双驱动一致。
- **权限**：JWT 权限版本校验 + RBAC + ABAC（跨店调货需城市经理及以上；AI 继承发起人权限）；登录/注册/AI/Agent 接口带分级限流。
- **AI**：Mock 服务基于已授权数据生成带来源/规则版本的回答；数值由确定性计算服务产出，大模型只解释与起草。切真实 DS Flash：`.env` 设 `AI_MODE=real` + `AI_ENDPOINT` + `AI_API_KEY`，在 `apps/api/src/modules/ai/aiClient.ts` 的 `askRealDsFlash` 接入。

## API 清单

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/login` | 登录（返回 JWT） |
| GET | `/api/auth/me` | 当前用户与权限范围 |
| GET | `/api/portal/branding?portal=&from=` | 公开读取租户品牌与专属入口信息（登录前可用） |
| GET/PUT | `/api/portal/settings` | 管理员读取/保存品牌、模块标题、Logo、页面风格、专属域名/slug 与企业 OSS / 门户跳转配置 |
| GET/POST | `/api/connectors` | 连接器列表 / 新增沙箱连接器（仅系统管理员） |
| GET | `/api/connectors/meta` | 标准对象字段元数据、转换方式与接入协议（可视化对接左侧列） |
| POST | `/api/connectors/assist/parse-doc` | AI 读取并识别接口文档，转换为可读中文名称并脱敏敏感信息 |
| GET/PUT | `/api/connectors/:id/doc` | 读取/保存连接器接口文档识别结果 |
| POST | `/api/connectors/:id/assist/plan` | 基于用户最新草稿映射生成 AI 对齐建议（不覆盖用户连线） |
| POST | `/api/connectors/:id/verify` | 沙箱连接器对接验收（文档 / 映射 / 沙箱同步 / 全量复核），失败返回错误与修复指导 |
| POST | `/api/connectors/:id/verify/agent` | Agent 自动验收：自动处理无需人确认的步骤，业务差异仍保留人工确认 |
| GET/PUT | `/api/connectors/:id/mappings` | 查看 / 重定义字段映射与值字典映射 |
| POST | `/api/connectors/:id/bindings` | 新增内外 ID 绑定（location/sku/inbound/supplier）；`DELETE /:bindingId` 删除 |
| POST | `/api/connectors/:id/mapping-versions` | 保存映射版本；`/:versionId/rollback` 回滚 |
| POST | `/api/connectors/:id/sync` | 触发同步：`mode=incremental`（默认）/ `full` |
| GET | `/api/connectors/:id/raw` | 原始记录与处理状态（processed/rejected/failed） |
| GET | `/api/foundation/summary` | 首批全量数据概况（系统自动生成，按租户统计） |
| POST | `/api/foundation/regenerate` | 管理员显式确认后重新生成首批全量数据（保留账号/权限/门户/连接器配置） |
| GET | `/api/recheck/diffs` | 全量复核差异（`status=pending` 默认筛选可选） |
| POST | `/api/recheck/diffs/:id/resolve` | 人工确认/驳回差异（不自动覆盖标准对象） |
| POST | `/api/recheck/run` | 管理员手动触发全量复核 |
| GET | `/api/receipt-exceptions?status=` | 收货差异异常列表（短收/多收/错货/破损），按状态筛选 |
| POST | `/api/receipt-exceptions/:id/review` | 有权限人员确认/驳回收货差异并关单 |
| GET | `/api/planning/context` | 节假日时段上下文（节前备货期/节假日高峰/节后回归期 + 分时段排班窗口 + 10 业态） |
| GET | `/api/playbook/calendar?date=&month=` | 12 个月场景日历、当月节假日与临近下一个节假日 |
| GET | `/api/planning/overview?industry=&phase=&date=&time=&scene=` | P4 人-场-货作战计划：场景概率、人/场/货/物流、风险预警、最佳/备选方案、任务清单（权限内） |
| GET/PUT | `/api/planning/params?industry=` | 用户历史规划参数读取 / 保存（行业标准参数 + 用户历史参数分层） |
| GET | `/api/issues` | 风险预警列表 |
| GET | `/api/issues/:id` | 预警诊断详情 |
| GET | `/api/issues/:id/solutions` | 方案比较（数值来自计算服务） |
| POST | `/api/issues/:id/confirm` | 有权者确认/改选（ABAC 校验）→生成调拨任务 |
| GET | `/api/tasks` | 任务列表与执行状态 |
| PATCH | `/api/tasks/:id/advance` | 推进任务状态（生成物流回执） |
| GET | `/api/shipments` | 在途运单 |
| GET | `/api/shipments/:id` | 运单追踪详情 |
| POST | `/api/ai/chat` | AI 对话（带来源/规则版本） |
| POST | `/api/ai/explain` | 异常解释 |
| GET | `/api/audit` | 审计记录 |

## 验证

```bash
npm run build    # tsc -b（前端/后端/E2E）+ 生产构建
npm run lint     # ESLint
npm test         # 130 个测试；独立 test.db，自动重新播种，不写 dev.db
npx playwright install chromium && npx playwright test   # 48 个 E2E；独立端口 API(3101)+前端(5174)+e2e.db，不与开发服务冲突
```

### 如何验证后端与 API 是否跑通

**方式一：一键脚本（推荐）** — 启动服务后运行，逐项打印健康/登录/预警/录入/AI/审计/401 结果：

```bash
npm run dev:all          # 启动 API(3001) + 前端(5173)
bash scripts/verify.sh   # 8 项核验，全绿即后端与 API 正常
```

**方式二：浏览器直接验证** — 打开 http://localhost:5173，登录（`admin / Admin@123456`）：
- 首页任务卡与 Top10 预测卡来自权限内真实数据；点击卡片 → 查看方案 → 人工授权，才生成草稿或调拨任务
- 系统设置页底部「数据录入」提交表单，走真实 API 写入数据库
- 首页 AI 助手提问，走后端 AI 服务，回答带来源与规则版本

**方式三：手动 curl** — 见下方 API 清单，先 `POST /api/auth/login` 拿 token，后续请求带 `-H "Authorization: Bearer <token>"`。
未登录访问任一 `/api/*` 应返回 401；店长角色跨店确认应返回 403（ABAC 权限边界）。

## 目录结构

```
apps/api/src/          # 后端
├── index.ts / app.ts / config.ts
├── db/                # DbAdapter（sqlite/postgres）+ DDL
├── middleware/        # auth(RBAC/ABAC) / error / logger(脱敏)
├── routes/            # auth/ingest/issues/tasks/shipments/ai/audit
├── modules/
│   ├── ai/aiClient.ts         # DS Flash 封装（mock/real）
│   ├── calc/ruleEngine.ts     # 确定性计算
│   └── audit/auditService.ts
└── seed.ts            # 种子数据
src/                   # 前端
├── api/               # API 客户端 + useIssues hook（feature flag）
├── pages/ features/ components/ mock/ styles/
vitest.globalSetup.ts  # 独立测试库初始化与播种
docker/                # Dockerfile + nginx
```

## 数据边界

- 第一批数据来自人工表单/Excel 导入，不接第三方实时接口（对齐 PRD）。
- 所有示例数值标记 synthetic；物流进度在第一批为模拟回执，不伪造真实实时。
- 敏感数据不落库、不进日志/模型上下文；审计留存 90 天。
- 后续：接 DS Flash 真实端点、第二批连接器（支付宝/WMS/物流/飞书）、上云迁移。

## 账号体系

登录页是独立全屏网页，支持**账号密码登录**和**注册**。密码在数据库中以 bcrypt 哈希存储，绝不存明文。

**预置账号**（登录页可点击一键填充）：

| 账号 | 密码 | 角色 | 数据范围 |
|---|---|---|---|
| `admin` | `Admin@123456` | 系统管理员 | 全租户 · 连接器 / 映射 / 权限 / 审计 |
| `user` | `User@123456` | 普通用户（店长） | 本店数据 · 只读分析 + 调货申请 |

**注册**：生产环境需配置 `REGISTRATION_INVITE_CODE` 邀请码；本地演示默认开放。账号 3-30 位字母数字下划线、密码至少 8 位、需姓名。新注册用户默认无可见数据范围，不能自助注册管理员。

**演示角色账号**（兼容旧方式，密码均为 `demo1234`）：店长 `manager_li`（李伟）、城市经理 `city_zhang`（张敏）、供应链计划 `planner_wang`（王芳）、仓库主管 `warehouse_chen`（陈刚）。也可用中文名登录。店长跨店调货会被 ABAC 拦截（403），可演示权限边界。

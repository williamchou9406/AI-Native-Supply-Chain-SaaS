# AI Native 供应链管理系统

## 产品定位

**AI Native 供应链管理系统**是一套通用的「供应链 + 门店」智能操作系统。不限于大型超市或仓储式零售——凡是需要管理「货在仓库/门店/在途之间流动、由人按权限确认调货」的场景都适用：4S 店（整车/配件跨店调拨）、餐饮连锁（中央厨房→门店食材补货、效期管理）、洗衣店（耗材补货）、便利店/药店/生鲜店等各类连锁门店。

核心价值：把「人找数据、人工跨系统调货」变成「AI 主动发现问题 → 带方案找有权者确认 → 执行调货 → 物流追踪 → 到店闭环」。

**Agent 定位：主动型贴身助理。** 登录后 Agent 不等用户点击，而是先主动巡检，把权限内的问题、风险、待办与关键变化整理成**任务卡清单**。首页按三层组织：① 身份与权限（角色、数据边界、权限凭证）；② Agent 层（拟人化问候、任务卡、文字/语音输入，语气风格可在系统设置中切换）；③ 洞察层（Top10 预测卡，给出观测信号、趋势预测和建议，点击即让 Agent 给出解决方案）。刷新只恢复当前页与会话，不回退登录页。

**最高优先级：权限收口。** 所有展示、问答、任务卡和预测卡都经过后端 `scopeService` 解析的数据边界过滤；金额数据无权限不下发，跨范围预警详情与方案直接拒绝。Agent 在权限范围内拥有最高操作权，但**任何写操作都必须经人工确认**后才执行：点击卡片只启动分析、生成方案与进度计划，授权节点单独呈现，人工节点不伪装自动完成。

> Demo 中的乳品/生鲜数据仅是一种演示业态，不代表产品边界。

## 当前阶段：真实后端 + MVP 核心闭环（第二阶段）

第一阶段完成单文件原型→React 工程化保真迁移；第二阶段已接入**真实后端 API、真实数据库、JWT 权限、AI Mock 服务**，前端已切换到真实 API。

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
| POST | `/api/ingest/manual` | 人工表单录入（字段映射+校验+批次回执） |
| POST | `/api/ingest/excel` | Excel 导入（multipart，逐行错误隔离） |
| GET | `/api/ingest/batches` | 导入批次历史 |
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
npm test         # 33 个测试；独立 test.db，自动重新播种，不写 dev.db
npx playwright install chromium && npx playwright test   # Playwright 自动管理 API(3001) 与前端(5173)，使用独立 e2e.db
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

# AI Native 供应链管理系统

## 产品定位

**AI Native 供应链管理系统**是一套通用的「供应链 + 门店」智能操作系统。不限于大型超市或仓储式零售——凡是需要管理「货在仓库/门店/在途之间流动、由人按权限确认调货」的场景都适用：4S 店（整车/配件跨店调拨）、餐饮连锁（中央厨房→门店食材补货、效期管理）、洗衣店（耗材补货）、便利店/药店/生鲜店等各类连锁门店。

核心价值：把「人找数据、人工跨系统调货」变成「AI 主动发现问题 → 带方案找有权者确认 → 执行调货 → 物流追踪 → 到店闭环」。AI 只分析/建议/起草，不自动执行、不自动写回外部系统。

> Demo 中的乳品/生鲜数据仅是一种演示业态，不代表产品边界。

## 当前阶段：真实后端 + MVP 核心闭环（第二阶段）

第一阶段完成单文件原型→React 工程化保真迁移；第二阶段已接入**真实后端 API、真实数据库、JWT 权限、AI Mock 服务**，前端已切换到真实 API。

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
- **权限**：JWT + RBAC（角色白名单）+ ABAC（跨店调货需城市经理及以上；AI 继承发起人权限）。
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
npm run build    # 前端类型检查 + 生产构建
npm run lint     # ESLint
npm test         # 16 个测试（6 单元 + 9 API 集成 + 1 页面渲染冒烟）
npx playwright install chromium && npx playwright test   # 截图回归（可选）
```

### 如何验证后端与 API 是否跑通

**方式一：一键脚本（推荐）** — 启动服务后运行，逐项打印健康/登录/预警/录入/AI/审计/401 结果：

```bash
npm run dev:all          # 启动 API(3001) + 前端(5173)
bash scripts/verify.sh   # 8 项核验，全绿即后端与 API 正常
```

**方式二：浏览器直接验证** — 打开 http://localhost:5173，登录（`admin / Admin@123456`）：
- 首页 Top3 预警来自真实数据库；点开卡片 → 改选方案 → 确认，会在后端生成调拨任务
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
prisma/                # 生产 PostgreSQL schema（参考；本机用 node:sqlite）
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

**注册**：登录页「注册」标签可自助创建普通用户账号（账号 3-30 位字母数字下划线、密码至少 8 位、需姓名）。注册用户一律为「店长」角色，不能自助注册管理员。

**演示角色账号**（兼容旧方式，密码均为 `demo1234`）：店长 `manager_li`（李伟）、城市经理 `city_zhang`（张敏）、供应链计划 `planner_wang`（王芳）、仓库主管 `warehouse_chen`（陈刚）。也可用中文名登录。店长跨店调货会被 ABAC 拦截（403），可演示权限边界。

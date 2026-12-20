# AI Native 供应链管理系统

> 一套面向「供应链 + 门店」场景的 **AI 智能操作系统**：把「人找数据、人工跨系统调货」变成「AI 主动发现问题 → 带方案找有权者确认 → 执行调货 → 物流追踪 → 到店闭环」。

本仓库只包含项目代码目录 [`ai-supply-chain/`](ai-supply-chain/)，详细文档与功能清单请见下方链接。

## 快速开始

```bash
cd ai-supply-chain
npm install
npm run dev:all        # 同时启动 API(3001) + 前端(5173)
```

- 前端：http://localhost:5173
- 后端健康检查：http://localhost:3001/health
- 演示账号：`admin / Admin@123456`、`user / User@123456`
- 环境要求：**Node.js ≥ 22.5.0**（使用内置 `node:sqlite`）

> 仓库已附带 `.env` 与 `dev.db`（种子数据），下载后按上面命令即可直接运行。若从别处clone后 JWT 报错，检查 `.env` 的 `JWT_SECRET` 是否存在。

## 核心能力

- **AI 主动巡检**：登录后自动整理权限内的问题、风险、待办为任务卡；点击即出诊断与方案。
- **权限收口**：RBAC + ABAC，位置/品类/字段三级数据范围，金额无权限不下发，敏感字段脱敏。
- **人工授权闭环**：任何写操作都需人工确认令牌，AI 只分析/建议/起草，不自动写回。
- **场景作战计划**：12 月场景 × 10 业态，人-场-货需求预测、缺口与调货方案，参数实时重算。
- **数据底座**：F0–F5 统一录入管线、沙箱连接器、全量复核差异、90 天审计。
- **3D 数字人助理**：本地 GLB 模型，DIY 设定、对话、晨报、定时任务。

## 文档

完整功能清单、架构说明、启动方式与账号体系见 **[项目主文档](ai-supply-chain/README.md)**。

> 说明：当前仓库代码为 MVP 核心闭环版本（基于提交 `3cc1243`）。

## 技术栈

React 18 + TypeScript + Vite + Tailwind CSS（前端） · Node.js + Express 5 + TypeScript（后端） · SQLite（node:sqlite）/ PostgreSQL 双驱动 · React Three Fiber（3D 数字人） · Vitest + Playwright（测试） · Docker Compose（部署）。

## 免责声明

演示数据（种子/沙箱）均为模拟数据（`synthetic=1`），不代表真实业务事实。AI 默认运行于 `mock` 规则引擎模式，接入真实模型与外部系统需另行配置。

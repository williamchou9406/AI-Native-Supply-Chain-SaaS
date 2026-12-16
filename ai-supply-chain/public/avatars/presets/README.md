# 数字人预设资产

- `navigator.glb`：本地生成的 Q 版机甲拟人数字人，非写实真人，约 34 MB。
- `navigator.png`：对应预览缩略图。
- `manifest.json`：运行时资产清单，登记 id、路径、配色、许可与能力。

## 使用策略

- 运行时只加载本地路径，不引用远程 URL。
- `guardian` 与 `amberManager` 是 `navigator.glb` 的材质配色变体，减少体积与加载成本。
- 当前资产为 GLB，不含 VRM 人形骨骼与授权元数据；`AvatarLoader` 保留 VRM 分支，后续可放入合规 VRM 并更新 manifest 后切换。
- 生成工具输出 URL 有效期为 24 小时，本目录已保存下载产物；上线前需确认分发许可并考虑压缩。

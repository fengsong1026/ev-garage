# 贡献指南

本项目只做**车主本人、本人账号、本人车辆**的只读采集与本地回放。提交前请先读 [`README.md`](README.md) 的免责声明和 [`CLAUDE.md`](CLAUDE.md) 的硬性约束。

## 可以接受的改动

- 只读采集、本机导出、数据包、回放、文档与测试
- 新的数据域或车型适配：必须用本人账号正常授权确认过接口，文档只写字段名与类型
- 性能、可访问性、空状态和错误提示
- 依赖升级与构建、测试改进

## 不接受的改动

- 任何车辆控制能力（解锁、启动、空调、寻车等）
- 绕过鉴权、证书固定、签名校验或应用层加密
- 采集他人账号或车辆、批量抓取、规避风控
- 提交真实数据：`data/`、`capture.jsonl`、`session.json`、HAR，或含真实轨迹的截图
- 提交含 Cookie、Token、VIN、车牌、精确坐标的日志或测试样例

## 本地检查

```bash
npm ci
npm run typecheck
npm run replay:typecheck
npm run lint
npm test
npm run build
```

需要页面联调时用 `npm run demo`（合成数据）或 `npm run replay`（本机真实数据）。不要把自己的 `data/` 放进 PR。

## 提交与许可证

- 小步提交，说明动机和验证方式。
- 安全问题请按 [`SECURITY.md`](SECURITY.md) 私下报告，不要开公开 issue。
- 代码以 [MIT](LICENSE) 发布；提交即表示同意按同一许可证分发。
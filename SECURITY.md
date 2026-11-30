# 安全策略

## 支持范围

只对 `main` 分支的最新提交提供安全修复。

## 报告问题

**不要**在公开 issue、PR 或讨论里贴出：

- Cookie、Token、二维码登录内容、手机号
- VIN、车牌、`vid`
- 真实轨迹坐标，或含真实位置的地图截图
- `capture.jsonl`、`session.json`、HAR 或其中的片段

请通过 GitHub 的私密漏洞报告提交：仓库 **Security → Report a vulnerability**（<https://github.com/fengsong1026/ev-garage/security/advisories/new>）。报告里只写复现步骤、影响范围和必要的字段名，不要附带真实凭据或轨迹。

## 在范围内

- 本机 API 的鉴权缺陷（回环 `Host`、同源 `Origin`、`X-Garage-Csrf` 校验）
- 数据包导入的路径穿越、符号链接、体积或加密处理问题
- 敏感信息被写入日志、Git 或页面
- 依赖中的已知漏洞

## 不在范围内

- 绕过小米的鉴权、证书固定、签名校验或应用层加密
- 车辆控制能力（解锁、启动、空调、寻车等）
- 获取他人账号或车辆数据
- 小米 App 或服务端本身的漏洞（请直接向小米报告）
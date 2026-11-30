# ev-garage

适配小米汽车 App 的个人车辆行程与充电数据归档、分析仓库。仅在车主本人授权、仅访问本人账号与车辆数据的前提下使用，**只读采集，不做任何车辆控制**。本项目是非官方项目，与小米公司没有任何关联，见下方[免责声明](#免责声明)。

> 当前状态：本地模块化单体。采集按业务分开，再按车辆写入 `data/vehicles/<vid>/`。每辆车有自己的原始归档和 `garage.db`。新车主路径见 [`docs/owner.md`](docs/owner.md)。

## 免责声明

*This is an unofficial personal project. It is not affiliated with, endorsed by, sponsored by, or authorized by Xiaomi Corporation, Xiaomi Auto, or any of their affiliates.*

- **与小米公司无关。** 本项目由个人开发者出于个人兴趣和学习目的独立开发，不代表小米公司（Xiaomi Corporation）、小米汽车或任何关联公司，与它们没有隶属、合作、赞助、授权或背书关系。「小米」「Xiaomi」「SU7」等名称与商标归其各自权利人所有，在此仅用于客观描述本项目所适配的车辆与 App，不构成商标授权或任何形式的官方关联。
- **只用于你自己的账号与车辆。** 本项目的代码按 [MIT 许可证](LICENSE) 发布，你可以自由使用、修改和分发；但本项目不支持、也不认可用它获取他人数据、批量采集他人车辆，或把他人数据用于商业化。
- **不绕过任何技术保护措施。** 不修改、反编译或再分发小米汽车 App，不绕过鉴权、证书固定、签名校验或应用层加密。遇到这类障碍应立即停止，改用官方提供的个人数据副本或导出功能。
- **不含官方代码或素材。** 仓库不包含小米公司的源代码、官方车模或其他受版权保护的素材。
- **接口无任何保证。** 使用的是 App 内部接口而非公开开放 API，随时可能变更或失效；不保证可用性、准确性或完整性。代码按「现状」提供，不附带任何明示或默示担保。
- **风险自担。** 使用本项目所产生的任何直接或间接损失、账号风险、数据泄露或法律后果，由使用者自行承担。使用者应确认自己已获得相应授权，并遵守所在地法律以及小米的服务条款与隐私政策。
- **权利人异议。** 如相关权利人或其授权代表认为本项目存在不当之处，请通过 issue 联系，作者将及时修改或移除相关内容。

## 安全边界

- 不绕过鉴权、证书固定、签名或应用层加密；不采集他人数据。
- Cookie、Token、手机号不入库、不进 Git、不进日志；VIN、车牌和精确坐标只写入本机 `data/`（0600/0700），不进入数据库摘要，也不进 Git。原始 HAR / flow 不保存。
- 脱敏抓包只记录结构；本地导出文件含精确坐标与车辆信息，必须 0600/0700、禁止云同步。
- 目录和命令以 [`docs/architecture.md`](docs/architecture.md) 为准；接口细节属于本机调研记录，不随仓库发布。

## 环境要求

- Node.js >= 22
- mitmproxy（仅抓包/会话引导时需要：`brew install mitmproxy`）

## 快速开始

```bash
npm install
npm test                      # 单元测试
npm run build                 # 编译到 dist/
npm run demo                  # 用合成数据打开页面
```

采集真实数据需要先抓包，见下方「本地导出」；`npm run collect:trip:probe` 是在已有会话后的小规模自检。回放说明见 [`docs/replay.md`](docs/replay.md)。

## 试试示例数据

还没有真实车辆数据时，可以先用合成数据看页面和回放：

```bash
npm run demo
```

脚本在 `data-demo/`（已忽略 Git）生成一辆虚构车辆、百余条合成行程和充电记录，然后启动到 <http://127.0.0.1:43174>。轨迹沿西湖一圈的示意路线，不包含任何真实行程、账号或定位。看完执行 `rm -rf data-demo` 即可清除；真实数据仍用 `npm run replay` 读取 `data/`。

## 界面预览

以下截图来自 `npm run demo` 的合成数据（截图为深色主题，导航右上角可切换深色 / 浅色）：

![总览](docs/images/demo-overview.png)

![行程](docs/images/demo-trips.png)

![充电](docs/images/demo-charges.png)

![回放](docs/images/demo-replay.png)

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `npm run build` | TypeScript 编译到 `dist/` |
| `npm run typecheck` | 仅类型检查 |
| `npm test` | 运行全部测试 |
| `npm test -- tests/collector-dates.test.ts` | 运行单个测试文件 |
| `npm test -- -t "walks backwards"` | 按测试名筛选 |
| `npm run lint` | ESLint |
| `npm run capture` | 启动 mitmweb（含脱敏 addon，端口 43188） |
| `npm run capture:headless` | 无头抓包，只写脱敏 JSONL |
| `npm run capture:session` | 额外捕获本地会话，用于自动导出（含 Cookie，谨慎） |
| `npm run collect:trip` | 采集名下每辆车的行程，范围来自该车的月份接口 |
| `npm run collect:trip:fresh` | 等待行程页面的新会话后采集 |
| `npm run collect:trip:probe` | 行程少量分页，写到临时目录 |
| `npm run collect:charge` | 采集名下每辆车的充电记录 |
| `npm run collect:charge:fresh` | 等待充电页面的新会话后采集 |
| `npm run collect:charge:probe` | 充电少量分页，写到临时目录 |
| `npm run project` | 用已有归档逐车重建 `garage.db` |
| `npm run backup` | 加密备份 `data/`（需 `BACKUP_PASSPHRASE`） |
| `npm run serve` | 只启动本机 API（127.0.0.1:43173） |
| `npm run replay` | 本机页面和 API（127.0.0.1:43174） |
| `npm run replay:demo` | 用 `data-demo/` 启动页面 |
| `npm run replay:typecheck` | 页面（Vue/TS）类型检查 |
| `npm run demo` | 生成合成示例数据到 `data-demo/` 并启动页面 |
| `npm run demo:seed` | 只生成合成示例数据，不启动 |

端口默认使用项目专用高位端口：本机 API `43173`、页面 `43174`、抓包代理 `43188`、mitmweb UI `43181`。需要改时分别用 `GARAGE_API_PORT`、`GARAGE_WEB_PORT`、`GARAGE_CAPTURE_PORT`、`GARAGE_WEB_UI_PORT`，避免和常用开发端口冲突。

## 抓包

仅用于本人设备/账号授权下的流量观察，完整步骤见 [`docs/capture-setup.md`](docs/capture-setup.md)。

```bash
brew install mitmproxy
npm run capture          # iPhone 代理指向 Mac IP:43188，Safari 访问 http://mitm.it 装证书
```

- 输出 `tools/mitm/output/capture.jsonl`：只有 method/host/脱敏路径/字段名与类型，**不记录任何值**。
- Web UI 在 `http://127.0.0.1:43181`，需输入终端启动时打印的认证 token；代理端口是 `43188`。
- 抓包结果、HAR、原始 flow 均已加入 `.gitignore`，不要提交。
- 若 App 使用证书固定，停止抓包，改用官方个人信息副本，不做绕过。

## 本地导出

完整说明见 [`docs/local-export.md`](docs/local-export.md)。

```bash
npm run capture:session
npm run collect:trip:fresh     # 启动后打开 App 的行程页面
npm run collect:charge:fresh   # 再打开充电记录页面
npm run project
npm run replay
```

加密备份：

```bash
BACKUP_PASSPHRASE='你的备份口令' npm run backup
```

- 输出 `data/vehicles/<vid>/raw/` 和该目录里的 `garage.db`。
- 仅调用已经确认的只读接口，不调用车辆控制。
- `data/` 含精确坐标与 VIN/车牌，已忽略 Git；不要同步到云盘或发给他人。

数据包在页面的「数据」里导入导出，只接受版本 3，导入前会加密备份。详见 [`docs/owner.md`](docs/owner.md)。

## 结构

```text
src/platform/          会话、只读 HTTP、落盘、SQLite、加密包
src/domains/trip/      行程
src/domains/charge/    充电
src/apps/collector/    collect:trip、collect:charge、project
src/apps/server/       127.0.0.1 API
web/                   Vue 页面、主题令牌与共享组件
tools/mitm/            脱敏抓包与会话捕获
tools/demo/            合成示例数据
tests/                 Vitest 单元测试
data/                  本机归档和数据库（git-ignored）
```

## 下一步

采集完成后用总览页看覆盖率：最早和最晚日期、记录数、缺失数、最近一次采集结果。抽样时对照 App 与页面上的时间、里程和起终点。

## 接口调研记录

接口路径、字段与分页的调研记录只有字段名和类型，不含任何凭据、VIN、车牌、坐标或记录值，**不在本仓库中**。它只对本人车主、且只用于自己账号和自己车辆的只读采集私下提供。

需要的话请开一个 [Issue](https://github.com/fengsong1026/ev-garage/issues/new/choose) 选择「接口记录申请」，说明车型和用途。不要在 Issue、截图或日志里附带 Cookie、`session.json`、VIN、车牌或真实轨迹。接口是 App 内部接口，可能随时变化，不保证可用。

## 参与

提 issue 或 PR 前请读 [`CONTRIBUTING.md`](CONTRIBUTING.md)；安全问题按 [`SECURITY.md`](SECURITY.md) 私下报告，不要在 issue 里贴凭据、VIN 或真实轨迹。

## 许可证

[MIT](LICENSE)。本项目是非官方项目，与小米公司无关；使用风险与责任由使用者承担，详见上方[免责声明](#免责声明)。
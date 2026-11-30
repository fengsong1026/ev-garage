# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 当前状态

当前实现是 **Node.js + TypeScript 本地模块化单体**。`src/platform/` 负责会话、只读 HTTP、落盘、SQLite 和加密包；`src/domains/trip/` 与 `src/domains/charge/` 各自调用已确认的只读接口。同一份会话的名下车辆按 `vid` 分目录：原始信封在 `data/vehicles/<vid>/raw/<业务>/`，列表和覆盖率在该目录的 `garage.db`。页面通过只监听 127.0.0.1 的 API 读取。Vitest、ESLint、构建均可用。

抓包工具链已就绪：mitmproxy 12.3.1 + `tools/mitm/redact_addon.py`；会话引导用 `session_capture_addon.py`。流程见 `docs/capture-setup.md`，导出见 `docs/local-export.md`。

充电记录是并行只读链路，命令见 `docs/charge-export.md`。已确认 `chargeList` 按月翻页；没有单独的详情或曲线接口。

`npm run replay` 同时启动 Vite（127.0.0.1:43174）和 `src/apps/server`（127.0.0.1:43173）。数据包由 `src/platform/package/` 打包，只接受版本 3。包内是 `data/vehicles/` 归档，不含数据库，含 VIN、车牌与精确 GPS，默认口令加密。导入前备份写入 `backups/`。

目录、命令和数据流以 `docs/architecture.md` 为准。接口事实以采集代码实际调用的端点为准；详细的接口调研记录只留本机，不随仓库发布。新车主操作顺序是 `docs/owner.md`。

## 核心原则（硬性约束）

- 仅采集**车主本人授权、本人账号及车辆**的数据；不绕过鉴权、证书固定、签名校验或应用层加密。若正常授权访问不可行，改用官方个人数据副本、App 分享/导出或项目方正式集成，**不篡改 App**。
- **只读采集**。严禁实现车辆控制、解锁、启动、空调等功能。
- 不采集其他车主/车辆数据；不假设小米云端永久保存全部历史 GPS 轨迹。
- 接口路径、参数、认证与分页已通过本人授权抓包确认（记录在本机，不入库），但仍属 App 内部接口，可能变化；不要臆造未观察到的字段。
- 不把「App 能展示轨迹」等同于「服务端允许导出原始 GPS 点」；地图上看到的路线可能是按路网计算出的，并非真实 GPS 轨迹。

## 敏感数据处理（硬性）

以下内容**不得**进入 Git、日志、实验报告或远程服务：Cookie、Token、密码、二维码登录内容、手机号、VIN、精确家庭/工作地点、完整 GPS 坐标、含上述内容的 HAR 原文件。

- `.env`、凭据、HAR 不入库；账号会话文件 0600，导出后删除。
- 脱敏抓包只写 `tools/mitm/output/capture.jsonl`；原始响应写入 `data/vehicles/<vid>/raw/` 后属于高敏感数据，必须 0600/0700 并禁止云同步。
- 抓包只保留 `tools/mitm/redact_addon.py` 生成的脱敏 JSONL；**不要**用 `mitmdump -w` 把原始 flow 写进仓库。`tools/mitm/output/`、`*.har`、`*.mitm`、`*.flow` 均已忽略。
- `data/` 含精确坐标、VIN、车牌，仅本机保存；备份必须加密，并与会话凭据分开保管。
- 数据页导出的数据包默认使用口令加密；明文导出必须由用户显式取消勾选。口令不写盘、不入日志、不进 URL；导入前备份写入 `backups/`，同样加密。
- 数据包接口只在本机 API 上提供：导出和导入只接受 POST，所有 `/api` 请求校验回环 `Host`、同源 `Origin` 与 `X-Garage-Csrf: 1`，限制上传/解压体积，并拒绝越界路径与符号链接归档。
- 回放页当前使用 OpenFreeMap 在线底图/本地底图，不启用外部路线规划，不会把轨迹发送给高德或 OSM 路由服务。`web/src/replay/amap-*.ts`、`car-overlay.ts`、`route-planner.ts` 为保留但未启用的高德实现（需要账号 Key），无 Key 时不要启用。

## 技术栈与架构

- **采集/导出**：Node.js + TypeScript（只读）
- **存储**：每辆车一个目录，`raw/` 是原始信封，`garage.db` 是投影。删掉某一辆的数据库后可由它自己的归档重建
- **前端**：Vue 3 + Vue Router + MapLibre GL
- **运行**：Mac 上 `npm run collect:trip` / `npm run collect:charge`，然后 `npm run project`；页面走本机 API

实际导出链路（`src/`）：

| 目录 | 职责 |
| --- | --- |
| `src/platform/` | 会话、Cookie Jar、只读 POST、原子写文件、SQLite、加密包。不知道行程或充电字段 |
| `src/domains/trip/` | 已确认的行程端点、分页、车辆目录里的 `raw/trip/`、投影 |
| `src/domains/charge/` | 已确认的充电端点、分页、车辆目录里的 `raw/charge/`、投影 |
| `src/apps/collector/` | `collect:trip`、`collect:charge`、`project` |
| `src/apps/server/` | 只监听 127.0.0.1 的 `/api/trip`、`/api/charge`、覆盖率和数据包 |
| `tools/mitm/` | 脱敏抓包、会话捕获 addon |
| `tools/demo/` | 合成示例数据（`npm run demo`，写入 `data-demo/`） |
| `tests/` | Vitest 单元测试 |
| `web/` | 总览、行程、回放、充电、数据 |
| `data/` | 导出结果（已忽略 Git） |

依赖只向内：页面依赖 API，API 依赖数据域和平台，数据域依赖平台。平台不引用数据域或页面。新车主文档是 `docs/owner.md`。

前端样式在 `web/src/styles/`（`tokens/base/shell/ui/replay`），主题由 `web/src/theme.ts` 和 `<html data-theme>` 控制，选择存 `localStorage['garage-theme']`；页面在 `web/src/pages/`，共享组件在 `web/src/components/`，聚合与格式化在 `web/src/ui/`。`npm run demo` 生成百余条合成行程和充电记录到 `data-demo/`。

## 数据模型与不变量

本地文件：

- `data/vehicles/<vid>/raw/trip/list/<cursor>.json`、`items/<tripId>-<hash>/detail.json`、`track.json`
- `data/vehicles/<vid>/raw/trip/months.json`、`month-stats/<YYYYMM>.json`、`vehicles.json`、`run.json`
- `data/vehicles/<vid>/raw/charge/list/<YYYYMM>.json`、`months.json`、`month-stats/<YYYYMM>.json`、`run.json`
- `data/vehicles/<vid>/garage.db`：这一辆车的摘要、行程摘要、充电摘要、覆盖率。轨迹点不进库。

- 行程摘要保留原始米和毫秒，并转换为公里和秒。时间以 UTC 保存，展示为 `Asia/Shanghai`。
- 数据包是版本 3 的 `manifest.json` + `data/vehicles/`（可加密，兼容 `openssl enc -aes-256-cbc -pbkdf2`）。导入前写加密备份，然后逐车按归档重建数据库。只接受当前格式和版本。
- 用稳定业务 ID 生成行程目录，重复导出覆盖同一文件。
- 轨迹保存接口原始数组。缺失详情或轨迹只记覆盖率，不伪造。
- 保留接口原始信封 `{code,message,data}`。
- 只调用已确认的只读接口，不调用车辆控制。

## 同步策略

- 行程和充电各自全量拉取，范围来自该业务的月份接口，命令不写死起止日期。
- 再次运行同一命令会按稳定 ID 覆盖归档，没有单独的增量窗口。
- 失败重试：429/5xx 指数退避，最多 3 次；401/403 停止并提示重新打开对应页面。
- 会话过期：暂停并提示重新授权。
- 某时段无轨迹不一定是故障：可能当时未开启记录、服务端未保存或已超保留期。

## 完整性验证

采集完成不等于数据完整。`npm run project` 把每辆车的覆盖率写入它的 `garage.db`：最早和最晚日期、记录数、缺失详情或轨迹的条数、列表页数、最近一次错误数。轨迹点留在归档里。对照 App 时看总览和行程页上的时间、里程、起终点，以及回放轨迹的首尾。

## 常用命令

```bash
npm install
npm run build              # tsc -> dist/
npm run typecheck          # tsc -p tsconfig.json --noEmit
npm run replay:typecheck   # vue-tsc -p web/tsconfig.json --noEmit
npm test                   # Vitest 全量测试
npm test -- tests/collector-dates.test.ts   # 运行单个测试文件
npm test -- -t "walks backwards"            # 按测试名筛选
npm run lint               # ESLint（flat config）
npm run capture            # mitmweb + 脱敏 addon（监听 0.0.0.0:43188）
npm run capture:headless   # mitmdump 无头模式，写 tools/mitm/output/capture.jsonl
npm run capture:session    # 额外捕获本地会话（含 Cookie），仅用于导出引导
npm run collect:trip       # 采集名下每辆车的行程到 data/vehicles/<vid>/
npm run collect:trip:fresh # 等待行程页面的新会话后采集
npm run collect:trip:probe # 只采会话中那一辆：2 页 + 2 条行程，不拉月统计
npm run collect:charge     # 采集名下每辆车的充电记录
npm run collect:charge:fresh
npm run collect:charge:probe
npm run project            # 逐车把已有归档重建进 garage.db
npm run serve              # 只监听 127.0.0.1:43173 的 API
BACKUP_PASSPHRASE='...' npm run backup   # 加密备份整个 data/ 到 backups/
npm run collect:notify     # collect:trip:fresh + logs/ + macOS 通知
npm run replay             # Vite 127.0.0.1:43174 + 本机 API
npm run replay:demo        # 用 data-demo/ 启动页面
npm run demo               # 合成示例数据到 data-demo/ 并启动页面
npm run demo:seed          # 只生成合成示例数据
```

- 运行环境要求 Node.js >= 22（`process.loadEnvFile`、`AbortSignal.timeout`、`node:sqlite`）。
- 原始响应在 `data/vehicles/<vid>/raw/`。列表和覆盖率在该目录的 `garage.db`，删库后由 `npm run project` 重建。

## 抓包工作流

- 启动 `npm run capture`；iPhone 与 Mac 同一 Wi‑Fi，iPhone 代理指向 Mac IP:43188，Safari 访问 `http://mitm.it` 安装证书并在「证书信任设置」中完全信任。
- mitmweb Web UI 在 `http://127.0.0.1:43181`，需输入终端启动时打印的认证 token；不影响 43188 代理。
- 输出 `tools/mitm/output/capture.jsonl`：仅 method、host、脱敏 path、query/header **名**、状态码、JSON 字段**名**与类型；**不含任何值**。文件权限 0600，已被 git 忽略。
- 过滤：环境变量 `MITM_PATH_FILTER` / `MITM_HOST_FILTER`，或 mitmweb 的 `~u` 表达式。
- `npm run capture:session` 只在引导本地导出时使用：`session_capture_addon.py` 会把会话 Cookie、`vid`、分页样本写入 `tools/mitm/output/session.json`（0600、已忽略）。该文件等同账号凭据，**不得提交、不得发到聊天**，导出后删除；默认 `npm run capture` 不加载它。
- 若 App 报网络错误或看不到可解密流量，可能是证书固定：停止，改用官方个人信息副本，不绕过。
- 完整步骤与故障排查见 `docs/capture-setup.md`。

## 实测接口结论

详见本机调研记录（不入库，只有字段名与类型，无任何值）。核心事实：

- 行程采集调用 `mobile.iccc.xiaomiev.com` 上的 `/mobile/trip/list`、`/mobile/trip/detail`、`/mobile/trip/track`、`/mobile/trip/queryTripMonths`、`/mobile/trip/queryMonthStats`，以及车辆列表。`/mobile/trip/dataPage` 抓包里出现过，当前不调用。
- `/mobile/trip/track` 返回 `locationTrack[]{times, longitude, latitude}`，确认是真实坐标点；短途十余点、长途上百点，点数与行程长度相关，采样间隔待评估。
- 请求参数为 `vid`（车辆标识）+ `tripId` / `beginDate` / `direction` / `month`；认证依赖 App 会话，Cookie 等敏感头未被记录。
- 成功码同时存在 `0` 和 `200`；服务端通过响应 `Set-Cookie` 轮换令牌，平台客户端维护 Cookie Jar。旧令牌很快失效，用对应业务的 `collect:<业务>:fresh`。
- 每个接口的请求头不同；`/mobile/trip/list` 带 `x-emascurl-config-id`，缺它会失败。
- 这是 **App 内部接口**，不是官方开放 API。当前导出是本人会话的只读原型；在确认官方/可持续授权方式前，不做长期无人值守采集。

## 开发约定

- TypeScript 优先，开启严格模式。HTTP 和落盘留在平台，业务字段留在对应的 `src/domains/<业务>/`。
- 接入新数据域时增加 `src/domains/<业务>/`、车辆目录里的 `raw/<业务>/`、`/api/vehicles/:vid/<业务>/` 和 `collect:<业务>`。平台代码不写该业务的接口路径。不要在未确认响应前写入。
- 多车只按 `vid` 分目录。采集只使用 `ownCarList`。日志不打印 `vid`。
- 本地导出以 `tripId` 文件路径实现幂等；轨迹整体覆盖；缺失只记录，不伪造。
- 本地导出写入 `data/`：含精确坐标、VIN、车牌。文件必须 0600、目录 0700；`data/` 已忽略 Git，禁止同步到云盘或发到聊天。导出后删除 `tools/mitm/output/session.json`。
- 在接口未确认前不做全量采集。实验和样例只保留字段名与类型，不写 Cookie、VIN、车牌或精确坐标。
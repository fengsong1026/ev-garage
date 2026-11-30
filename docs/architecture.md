# 架构

当前代码是跑在本机上的模块化单体。实际调用哪些接口以采集代码里的端点为准；详细的接口调研记录只留本机，不随仓库发布。从空目录到看见自己的数据，按 [`owner.md`](owner.md) 操作。

任何一个车主只用自己的手机、自己的会话和自己的 `data/`，就能在这台 Mac 上完成采集、查看、回放和备份。时间范围来自这个账号自己的月份接口。

## 分层

```text
web/                         Vue 页面：总览、行程、回放、充电、数据
src/apps/server/             只监听 127.0.0.1 的 API
src/apps/collector/          collect:trip、collect:charge、project
src/domains/trip/            行程域
src/domains/charge/          充电域
src/platform/                会话、只读 HTTP、原始归档、SQLite、加密包
tools/mitm/                  脱敏抓包与会话引导
tools/demo/                  合成示例数据（写入 data-demo/）
```

`npm run demo` 用 `tools/demo/seed.ts` 生成一辆虚构车辆、几条合成行程和充电记录到 `data-demo/`，再以 `GARAGE_DATA_DIR=data-demo` 启动同一套 API 和页面。它不读写 `data/`，只用于没有真实数据时看界面。

依赖只向内：页面依赖 API，API 依赖数据域和平台，数据域依赖平台。平台不知道行程或充电的字段，也不引用 `src/domains`、`src/apps` 或 `web`。数据域不引用 `src/apps` 或 `web`。

```mermaid
flowchart TD
  web[Vue页面]
  api[本地API]
  domains[行程域与充电域]
  platform[平台内核]
  raw[车辆目录里的原始信封]
  db[每辆车的garage.db]
  web --> api
  api --> domains
  api --> db
  domains --> platform
  platform --> raw
  raw --> db
```

原始 JSON 是归档。SQLite 是给列表、统计和覆盖率用的投影，只能由归档重建。轨迹点留在归档文件里，数据库只保存摘要和文件位置。

## 约束

- 只采集车主本人账号、本人车辆的数据。只调用已经确认、并且采集代码实际调用的只读接口。
- 车辆控制、解锁、启动、空调、充电启停不出现在客户端、路由或页面上。
- Cookie、Token、VIN、车牌、精确坐标、充电地点和金额只留在本机 `data/` 与 0600 会话文件中。会话文件导出后删除。
- API 只接受本机回环请求，并校验 Host、Origin 和 `X-Garage-Csrf: 1`。
- 地图回放不把轨迹发给外部路线服务。
- 采集命令按业务分开：`collect:trip`、`collect:charge`，以及各自的 `:fresh`、`:probe`。没有不带业务名的 `collect`，也不用一个开关在行程和充电之间切换。
- 新的数据域必须先有脱敏抓包结论，再按三件套加入：已确认端点、车辆目录里的 `raw/<业务>/`、投影。同时增加该车的 API 和 `collect:<业务>`。平台代码不出现该业务的接口路径。
- 同一份会话可以有多辆名下车辆。数据按 `vid` 分目录，不建用户表。只采集 `ownCarList`。

## 会话

`tools/mitm/output/session.json` 的 schema 是 `garage-session/v2`，权限必须是 0600。平台读取 origin、`vid`、请求头、Cookie、`cookie_jar`、按路径分开的 `request_headers`、车型、捕获时间，以及不解释内容的 `domains`。行程样本在 `domains.trip`，充电样本在 `domains.charge`。

某个 `collect:<业务>` 缺少该业务样本时，只提示重新打开对应的 App 页面。

## 采集

```text
npm run collect:trip
npm run collect:trip:fresh
npm run collect:trip:probe
npm run collect:charge
npm run collect:charge:fresh
npm run collect:charge:probe
npm run project
npm run demo
```

命令先读 `ownCarList`，再逐辆采集。`--vid` 只采名下的这一辆。`:probe` 只采会话里的那一辆。某一辆失败不影响下一辆。日志只打车型和数量。

行程调用 `getUserCarListV3`、`/mobile/trip/list`、`detail`、`track`、`queryTripMonths`、`queryMonthStats`。列表从今天所在月往前翻页，`beginDate` 格式来自会话样本，下一页是返回的第一天减 1，直到 `queryTripMonths` 给出的最早月份。每辆车的 `vehicles.json` 只保留这一辆。

充电调用 `chargeList`、`queryMonths`、`queryMonthStats`。`direction=1`，`beginMonth=YYYYMM`，下一页是上一个自然月，直到 `queryMonths` 的起始月。空月份继续向前。列表项就是 App 上的全部字段，不写详情或曲线文件。

`/mobile/trip/dataPage` 在抓包里出现过，当前采集不调用它。也没有单独的年统计接口或 `year-stats` 目录。

平台 HTTP 只接受调用方传入的路径、请求头和请求体。成功码是 `0` 和 `200`–`299`。401/403 停止。429/5xx 指数退避，最多尝试 3 次（含首次）。请求间隔 350ms，超时 30 秒。日志只有阶段和状态码。

`:fresh` 等待该业务页面产生的新会话。`:probe` 只拉会话中那一辆车的少量分页，并写到临时目录下的 `vehicles/<vid>/`：行程是 `/tmp/garage-trip-probe`（2 页、2 条行程、不拉月统计），充电是 `/tmp/garage-charge-probe`（2 页、不拉月统计）。

一个业务失败不改另一个业务的归档。重复导出按稳定业务 ID 覆盖同一文件。缺详情或轨迹只记覆盖率。

## 归档与数据库

```text
data/vehicles/<vid>/
├── garage.db
└── raw/
    ├── trip/
    │   ├── list/<cursor>.json
    │   ├── items/<tripId>-<hash>/detail.json
    │   ├── items/<tripId>-<hash>/track.json
    │   ├── months.json
    │   ├── month-stats/<YYYYMM>.json
    │   ├── vehicles.json
    │   └── run.json
    └── charge/
        ├── list/<YYYYMM>.json
        ├── months.json
        ├── month-stats/<YYYYMM>.json
        └── run.json
```

`<vid>` 与接口返回值一致，并且只能作为一级目录名：字母、数字、`.`、`_`、`-`，最长 128。不合规则的车辆会被跳过。

目录 0700，文件 0600。原始响应保留 `{ code, message, data }`。

每辆车自己的 `garage.db` 使用 Node 自带的 `node:sqlite`，权限 0600。表：

| 表 | 内容 |
| --- | --- |
| `vehicle` | `vid`、车型。不保存 VIN 和车牌列 |
| `trip` | 起止时间、本地时间、米/毫秒与公里/秒、起终点名称、是否有详情和轨迹、归档路径 |
| `charge` | `charge_id`、开始时间、电量、时长、电量字符串、充电类型、列表文件路径 |
| `coverage` | 每个业务的最早/最晚日期、记录数、缺失数、列表页数、错误数、采集时间和状态 |

行程的缺失数是没有详情或轨迹的行程。充电的缺失数是月份范围内没有列表文件的月份。

`npm run project` 逐车读取 `data/vehicles/<vid>/raw` 并重建，不访问网络。打开某一辆车时如果它的数据库不存在，API 只重建这一辆。删掉该车的 `garage.db` 后再运行 `project` 可以恢复它的列表和覆盖率；轨迹点仍在 `track.json`。

行程时间以 UTC 保存，页面展示为 `Asia/Shanghai`。里程由米换算成公里，时长由毫秒换算成秒。充电的电量、金额和时长保持接口原值。

## 本机 API

`npm run serve` 只监听 `127.0.0.1:43173`（可用 `GARAGE_API_PORT` 改端口）。数据目录、车模目录和备份目录分别可用 `GARAGE_DATA_DIR`、`GARAGE_MODELS_DIR`、`GARAGE_BACKUP_DIR` 覆盖，默认是 `data/`、`web/public/models/`、`backups/`。`npm run replay` 同时启动这个 API 和 Vite。Vite 在 `127.0.0.1:43174` 把 `/api` 代理过去（可用 `GARAGE_WEB_PORT` 改页面端口），并保持浏览器原来的 Host，这样 Origin 能和 Host 对齐。

每个 `/api` 请求都要回环 Host、同源 Origin 和 `X-Garage-Csrf: 1`。

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/api/vehicles` | 已有车辆的 `vid` 和车型 |
| GET | `/api/vehicles/:vid/coverage` | 这一辆车的摘要和覆盖率 |
| GET | `/api/vehicles/:vid/trip/trips` | 行程列表 |
| GET | `/api/vehicles/:vid/trip/trips/:id` | 一条行程的详情字段 |
| GET | `/api/vehicles/:vid/trip/replay` | 回放目录；轨迹点从该车归档读取 |
| GET | `/api/vehicles/:vid/charge/months` | 有记录的月份 |
| GET | `/api/vehicles/:vid/charge/records?month=` | 该月充电列表 |
| GET | `/api/vehicles/:vid/charge/stats?month=` | 该月充电统计 |
| GET | `/api/models` | `web/public/models` 里的车模 |
| POST | `/api/package/export` | 导出版本 3 数据包 |
| POST | `/api/package/import` | 导入版本 3 数据包并逐车重建数据库 |

未知或不合规则的 `vid` 返回 404。

读轨迹时拒绝 `..`、越界路径和符号链接。

## 页面

| 路径 | 页面 |
| --- | --- |
| `/` | 总览：当前车辆的最早和最晚日期、记录数、缺失数、最近一次采集结果 |
| `/trips` | 当前车辆的行程列表 |
| `/replay` | MapLibre 回放。坐标留在本机，不发给外部路线服务 |
| `/charges` | 按月看当前车辆的充电列表和月统计 |
| `/data` | 版本 3 数据包的导出和导入，包含全部车辆 |

顶栏可以选择车辆，选择记在本机 `localStorage`。

没有数据时，页面说明下一步是抓包、采集、再运行 `project`。

## 数据包与备份

数据包由 `src/platform/package/` 生成。清单格式是 `garage-data-package` 版本 3，内容是 `manifest.json` 加 `data/vehicles/<vid>/` 里的归档。不打包 `garage.db` 和 `*.tmp`。默认用口令做 AES-256-CBC（`openssl enc -aes-256-cbc -pbkdf2`）。导入只接受版本 3：合并按车辆目录覆盖，替换换成包内的 `data/`。现有目录非空时，先在 `backups/` 写加密备份，备份失败则中止。导入后逐车重建数据库。

`npm run backup` 把整个 `data/`（含数据库）打成 `backups/ev-garage-<时间>.tar.gz.enc`。口令用 `BACKUP_PASSPHRASE`，不写进仓库，并与会话文件分开保管；数据目录和备份目录可用 `DATA_DIR` / `BACKUP_DIR` 覆盖。这种整目录备份没有数据包清单，不能从「数据」页导入。

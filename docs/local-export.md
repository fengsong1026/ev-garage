# 本地数据导出

只读导出：使用车主本人 App 会话，按该账号月份接口返回的范围拉取行程或充电数据。**不调用任何车辆控制接口。** 目录和数据流见 [`architecture.md`](architecture.md)。新车主从空目录开始的顺序见 [`owner.md`](owner.md)。

## 前置条件

1. `npm run capture:session` 正在运行（同时加载脱敏 addon 与会话捕获 addon）。
2. `tools/mitm/output/session.json` 已生成，权限 0600。
3. 服务端会轮换会话 Cookie，因此令牌有时效。推荐使用 `--fresh`：导出器会等待 App 下一次请求产生新令牌后立即开始。

## 命令

```bash
npm run collect:trip
npm run collect:trip:fresh
npm run collect:trip:probe
npm run collect:charge
npm run collect:charge:fresh
npm run collect:charge:probe
npm run project
```

没有不带业务名的 `collect`。范围来自该车自己的月份接口，命令里不写车辆起止日期。默认采集名下每一辆车；`--vid` 只采一辆。`:fresh` 等待该业务页面产生的新会话。`:probe` 只拉会话中那一辆车的少量分页，并写到临时目录。

两个采集命令共用这些开关：

| 开关 | 作用 |
| --- | --- |
| `--session <path>` | 会话文件，默认 `tools/mitm/output/session.json` |
| `--out <dir>` | 数据根目录，默认 `data` |
| `--vid <vid>` | 只采名下的这一辆 |
| `--fresh` | 先等该业务页面产生新会话再开始 |
| `--probe` | 只采会话里的那一辆，写到临时目录 |
| `--max-pages <n>` | 限制列表分页数（正整数） |
| `--max-month-stats <n>` | 限制月统计数量（非负整数，0 表示不拉） |
| `--max-trips <n>` | 仅行程：限制详情和轨迹的条数（正整数） |

通过 npm 传这些参数要加 `--`，例如 `npm run collect:trip -- --out /tmp/garage-trip`。

## 输出结构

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

- 原始响应以 `{ code, message, data }` 写入对应业务目录。
- 每辆车的列表、统计和覆盖率在它自己的 `garage.db`。轨迹点只留在 `track.json`。
- `vehicles.json` 只保留这一辆，避免把其他车的 VIN 和车牌写进这个目录。
- 充电列表项就是 App 上的全部字段，不单建详情或曲线文件。
- 所有文件 0600、目录 0700，`data/` 已被 `.gitignore` 忽略。

下面「导出结果」说明如何查看自己账号的数量；本文不记录任何一次真实导出的具体数字。

## 单位与时区

- `trip/list` 中 `drivingMileage` 为**米**，`drivingDuration` 为**毫秒**，
  `tripStartTime` / `tripEndTime` 为 epoch 毫秒。
- 行程表保留原始米和毫秒，并转换为公里和秒。
- 开始和结束时间以 UTC ISO 保存，展示为 `Asia/Shanghai` 本地时间。
- 月度统计 `monthMileage` 为公里字符串，`maxTripDuration` 为毫秒；
  月份按 `Asia/Shanghai` 切分。

## 导出结果

每次导出的数量取决于账号自己的数据，本文不记录具体数字。采集结束后运行 `npm run project`，在总览页或该车的 `garage.db` 里查看最早/最晚日期、记录数、缺失详情或轨迹的条数、列表页数和最近一次错误数。需要和 App 对照时，抽几条比较时间、里程和起终点。

## 导出逻辑

- 列表游标：`beginDate` 为 `YYYYMMDD`，`direction: 1`，下一页 `beginDate = 返回的第一天 - 1`，直到 `queryTripMonths` 给出的最早月份。当前月若未出现在月份列表里，仍会从今天所在月开始拉。
- 每条行程：调用 `/mobile/trip/detail` 和 `/mobile/trip/track`，按稳定 `tripId` 去重。
- 月度统计：`queryMonthStats` 使用 `YYYYMM` 格式。
- 请求间隔 350ms；429/5xx 指数退避，最多尝试 3 次（含首次）。
- 服务端通过响应 `Set-Cookie` 轮换令牌，客户端维护内存 Cookie Jar 并自动续期。
- 每个接口使用抓包得到的独立请求头（如 `trip/list` 的 `x-emascurl-config-id`）。

## 再次导出

重复运行 `npm run collect:trip` 会按同一个行程 ID 覆盖归档。范围每次都由月份接口决定。采集结束后运行 `npm run project` 重建数据库。长时间未导出时，用 `npm run collect:trip:fresh` 等待新令牌。

## 成功与失败判断

- 接口成功码：观察到 `0` 和 `200` 两种，均视为成功。
- 401/403：会话失效或与设备绑定。用 `npm run collect:trip:fresh` 或 `npm run collect:charge:fresh`，并打开对应的 App 页面；不要绕过。
- 覆盖率写在 `garage.db`：记录数、缺失详情或轨迹的条数、列表页数、最近一次采集的错误数。缺文件只记缺失，不补造内容。
- 轨迹点留在各行程的 `track.json`；抽稀情况按行程长度另行评估。

## 加密备份

```bash
BACKUP_PASSPHRASE='你的备份口令' npm run backup
# 输出：backups/ev-garage-YYYYMMDD-HHMMSS.tar.gz.enc（0600）
```

- 使用 `openssl enc -aes-256-cbc -pbkdf2 -salt`；口令通过环境变量传入，不写入仓库。
- `DATA_DIR` / `BACKUP_DIR` 可改要备份的数据目录和输出目录，默认 `data/` 和 `backups/`。
- `backups/` 已加入 `.gitignore`。备份包含 VIN、车牌、精确坐标，必须与口令分开保管。
- 解密：

  ```bash
  BACKUP_PASSPHRASE='你的备份口令' openssl enc -d -aes-256-cbc -pbkdf2 \
    -in backups/xxx.tar.gz.enc -out ev-garage.tar.gz -pass env:BACKUP_PASSPHRASE
  ```

- 建议定期备份到离线介质或可信存储，不要同步到公共云盘。

## 数据包导入 / 导出

数据页的「导入 / 导出数据包」可把 `data/` 打包带走，或在另一台机器上恢复。

- **导出**：默认用口令加密为 `ev-garage-package-<时间>.tar.gz.enc`。取消勾选「使用口令加密」会导出明文 `.tar.gz`，只有明确知道风险时才这样做。
- **包内容**：根目录 `manifest.json`（格式 `garage-data-package`，版本 3）+ `data/vehicles/<vid>/` 归档。不打包 `garage.db` 和 `*.tmp`。清单只记录格式、时间和是否加密，不含坐标。
- **导入**：只接受版本 3。默认按车辆目录合并，同名文件以包内为准。勾选覆盖会先清空现有 `data/` 再换成包内快照。导入后逐车重建数据库。
- **导入前备份**：现有 `data/` 非空时，两种模式都会先在 `backups/` 生成 `ev-garage-pre-import-<时间>.tar.gz.enc`，使用导入时填写的同一口令；备份失败会中止导入。
- 导入只认当前清单格式。整目录备份仍用 `npm run backup`。
- 加密参数与备份脚本一致：

  ```bash
  openssl enc -d -aes-256-cbc -pbkdf2 \
    -in ev-garage-package-xxx.tar.gz.enc -out package.tar.gz -pass env:PASS
  tar -tzf package.tar.gz
  ```

- 导入/导出只在本机运行：API 监听 `127.0.0.1:43173`，页面在 `127.0.0.1:43174` 反代。请求需回环 Host、同源 Origin 与 `X-Garage-Csrf: 1`。上传上限 256 MiB，解压上限 4 GiB；归档中的绝对路径、`..`、符号链接和硬链接会被拒绝。
- 数据包含 VIN、车牌和精确 GPS：不要上传云盘、网盘，不要发到聊天；口令不会写盘，忘记后无法恢复。

## 失败通知

```bash
npm run collect:notify
```

- 默认运行 `collect:trip:fresh`，输出写入 `logs/collect-*.log`（0600，已忽略）。
- 成功/失败都会发送 macOS 本地通知；失败时脚本以非零退出码结束。
- 可用 `COLLECT_COMMAND` / `NOTIFY=0` / `LOG_DIR` 覆盖，便于测试或接入外部告警。

## 安全

- 每辆车的 `raw/trip/vehicles.json` 含该车 VIN、车牌；`track.json` 含精确坐标。不要提交、同步到云盘或发到聊天。
- 导出完成后：
  1. 删除 `tools/mitm/output/session.json`；
  2. 停止 `npm run capture:session`；
  3. iPhone 关闭 Wi-Fi 代理并删除 mitmproxy 证书描述文件。
- 这是 App 内部接口，不是官方开放 API；仅用于本人账号、本人车辆的只读分析。
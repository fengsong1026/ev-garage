# 抓包环境

仅用于**车主本人授权、本人设备与账号**的流量观察。只读，不绕过证书固定、签名或应用层加密。脱敏结果用来确认字段结构；会话捕获只用来引导一次本地导出。确认过的接口只记录在本机，不随仓库发布。

## 安装

```bash
brew install mitmproxy
mitmdump --version    # 已验证 12.3.1
```

## 启动

图形界面（mitmweb，推荐）：

```bash
npm run capture
# 等价于：
# mitmweb --listen-host 0.0.0.0 --listen-port 43188 \
#   --web-port 43181 --scripts tools/mitm/redact_addon.py
```

无头模式（长期跑、只看脱敏 JSONL）：

```bash
npm run capture:headless
```

- 默认输出：`tools/mitm/output/capture.jsonl`，权限 0600，已被 `.gitignore` 忽略。可用 `MITM_REDACT_OUTPUT` 改路径；会话捕获的输出路径用 `MITM_SESSION_OUTPUT`。
- `--listen-host 0.0.0.0` 会让代理监听局域网，**只在可信网络使用**。
- 端口被占用时可换 `43189` 等；代理端口用 `GARAGE_CAPTURE_PORT`、Web UI 端口用 `GARAGE_WEB_UI_PORT` 覆盖，并同步修改手机代理端口。默认 `43188` / `43181` 是项目专用高位端口，避开 `5173`、`8088` 等常用端口。
- Web UI 在 `http://127.0.0.1:43181`；mitmweb 12 会要求输入**终端启动时打印的认证 token**。这只影响 Web UI，不影响 iPhone 通过 43188 代理。
- 若 npm 缓冲导致看不到 token，改用 `npm run capture:headless`，直接分析 JSONL。

> 不要用 `-w flows.mitm` 保存原始流量到仓库目录：原始 flow 含 Cookie/Token/坐标。本项目只保留 addon 生成的脱敏 JSONL。若临时需要原始 flow，请放在仓库外并尽快删除。

## iPhone 配置

1. iPhone 与 Mac 连接**同一个 Wi‑Fi**（USB 线只用于充电/信任，不承担 HTTPS 解密）。
2. 查询 Mac 局域网 IP：`ipconfig getifaddr en0`（有线可能是 `en1`）。
3. iPhone：设置 → Wi‑Fi → 当前网络 → 配置代理 → 手动 → 服务器填 Mac IP，端口 `43188`。
4. iPhone Safari 打开 `http://mitm.it`，选择 iOS，安装 mitmproxy 描述文件。
5. 设置 → 通用 → 关于本机 → 证书信任设置 → 打开 mitmproxy 的完全信任。
6. 打开小米汽车 App，观察 `tools/mitm/output/capture.jsonl`。

## 会话捕获（仅用于本地导出）

默认的脱敏 addon 不会记录 Cookie、`vid` 或日期值，因此无法直接自动拉取全部行程。导出前需要做一次**本地会话捕获**：

1. 在终端按 Ctrl+C 停掉当前的 `npm run capture`。
2. 重新启动带会话捕获的代理：

   ```bash
   npm run capture:session
   ```

3. 每次只打开一个页面。行程采集前打开行程页；充电采集前打开充电记录页。两个页面都会把样本写进同一个会话文件的 `domains.trip` 或 `domains.charge`。
4. 输出：`tools/mitm/output/session.json`（schema `garage-session/v2`，权限 0600，**含真实会话 Cookie**）。
5. 该文件仅留在本机供导出使用，**不要发到聊天、邮件或 Git**；导出结束后删除。

捕获内容：origin、cookie、非 Cookie 请求头、`vid`、车型，以及按业务分开的列表样本（分页游标、日期范围、条数）和月份样本。
不捕获：响应体、坐标、`tripId`、`chargeId`、VIN、车牌、用户标识；也不保存行程或充电记录本身。

> 这个文件等同于账号会话凭据。拿到它的人可以以你的身份访问 App 数据，务必只保存在本机。

## addon 记录什么

`tools/mitm/redact_addon.py` 只写元数据和 JSON **结构**：

- 请求：method、host、脱敏 path、query 参数**名**、header **名**、content-type
- 响应：状态码、content-type、字节数、JSON 字段名与类型
- 路径中的纯数字/UUID/长 ID 段替换为 `{id}`；UUID 形式的对象 key 替换为 `{id}`
- 敏感 query 名和 header 名直接丢弃：auth、cookie、token、session、signature、password、api key、phone、vin、gps、latitude/longitude、location、address 等
- **绝不记录任何标量值**：不写 body、不写坐标、不写 token

示例（本次端到端测试的真实输出）：

```json
{"schema":"mitm-redact/v1","captured_at":"...","flow_id":"...","request":{"method":"GET","host":"127.0.0.1","path":"/api/v1/trips/{id}","query_keys":["month"],"header_names":["Accept","Host","Proxy-Connection","User-Agent"],"content_type":""},"response":{"status":404,"content_type":"text/html","body_bytes":469}}
```

JSON 响应只保留形状：

```json
{"data":{"tripId":"string","vehicleId":"string","latitude":"number","longitude":"number","token":"string","stops":{"__type":"array","length":1,"item":{"name":"string","lat":"number","lng":"number"}}}}
```

注意：字段**名**会保留（这是分析需要的），字段**值**一律不保留。

## 过滤

- mitmweb 界面里的过滤表达式，例如 `~u trip`、`~u history`、`~u energy`。
- 或用环境变量只记录相关路径/域名：

```bash
MITM_PATH_FILTER='trip|journey|history|trajector|track|gps|energy|vehicle' npm run capture:headless
MITM_HOST_FILTER='xiaomi|mi\.com' npm run capture:headless
```

充电记录单独抓一轮，每次只打开一个界面（列表、更早分页、一条详情、曲线或地图）：

```bash
MITM_PATH_FILTER='charge|charging|energy|pile|order|station' npm run capture
```

只凭关键词下结论不够。每次只打开一个界面，再对照 App 上刚做的操作判断请求属于哪一步。

## 分析与清理

- 直接对 JSONL 做 grep/统计，或让 Claude 汇总「端点清单 + 字段字典」。
- 关闭抓包后：iPhone 关闭代理、删除描述文件；停止 `npm run capture`。
- 抓包记录与原始 HAR 不得提交 Git；仓库已忽略 `*.har`、`tools/mitm/output/`、`*.mitm`、`*.flow`。

## 故障排查

| 现象 | 排查 |
| --- | --- |
| 手机上不了网 | 代理 IP/端口错误；Mac 与手机不在同一网段；路由器开了 AP 隔离 |
| Safari 能抓、App 不能 | 证书未完全信任；或 App 使用了证书固定/QUIC |
| 证书安装页打不开 | 先用 Safari 访问 `http://mitm.it`，确认代理已生效 |
| 有请求但无 JSON 字段 | 响应不是 JSON（二进制/图片/HTML），addon 只记录元数据 |
| 端口 43188 被占用 | 换端口（如 43189），同时改手机代理设置 |
| App 报网络错误 | 可能是证书固定。**停止，不要绕过**；改用官方个人数据副本/导出 |

HTTP/3（QUIC）流量可能不经过代理；如果怀疑 App 使用 QUIC，先记录现象，不据此下结论。
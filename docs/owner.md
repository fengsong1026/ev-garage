# 新车主使用顺序

只采集你自己账号、自己车辆的数据。程序只读取 `data/vehicles/<vid>/` 里的当前归档。时间范围来自你的账号自己返回的月份，不写死某一辆车的提车日。

## 0. 先看演示（可选）

```bash
npm run demo
```

生成一辆虚构车辆、几条合成行程和充电记录到 `data-demo/`（已忽略 Git），然后打开页面。它不读写 `data/`；看完执行 `rm -rf data-demo` 即可。

## 1. 安装

```bash
npm install
```

需要 Node.js 22 或更新版本。抓包时还要 `brew install mitmproxy`。

## 2. 脱敏抓包

手机和这台 Mac 在同一 Wi-Fi。步骤见 [`capture-setup.md`](capture-setup.md)。每次只做一个 App 操作。

```bash
npm run capture
```

## 3. 捕获自己的会话

```bash
npm run capture:session
```

会话文件是 `tools/mitm/output/session.json`（`garage-session/v2`，权限 0600）。它等于账号凭据，导出后删除，不要发到聊天或 Git。

分别打开这两个页面，让文件里出现对应业务的样本：

| App 页面 | 随后运行的命令 |
| --- | --- |
| 行程 | `npm run collect:trip` |
| 充电记录 | `npm run collect:charge` |

如果某个命令提示缺少该业务的样本，回到 App 重新打开那个页面，不要改用另一个业务的会话。

## 4. 采集

```bash
npm run collect:trip
npm run collect:charge
```

令牌很快失效时，先启动命令，再在手机上打开对应页面：

```bash
npm run collect:trip:fresh
npm run collect:charge:fresh
```

自检只拉少量分页，写到临时目录：

```bash
npm run collect:trip:probe
npm run collect:charge:probe
```

同一份会话会采集 `ownCarList` 里的每一辆车，分别写入 `data/vehicles/<vid>/`。`--vid` 只采其中一辆，并且这辆车必须在名下。`:probe` 只采会话里的那一辆。一辆失败不影响下一辆。重复导出按同一个业务 ID 覆盖。缺详情或轨迹只记在覆盖率里，不补造。只采集名下车辆。

## 5. 重建数据库

```bash
npm run project
```

这一步逐车读取已经落下的归档，写成每辆车目录里的 `garage.db`（0600）。它不访问网络。删掉某一辆的数据库后可以再跑一次，从该车归档完整重建。轨迹点留在归档文件里，数据库只保存摘要和文件位置。

本地 API 打开某一辆车时，如果它的数据库不存在，也会按该车归档重建。

## 6. 打开页面

```bash
npm run replay
```

浏览器打开 `http://127.0.0.1:43174`。API 只监听 `127.0.0.1:43173`，页面请求由 Vite 代理过去。页面有总览、行程、回放、充电和数据管理。有多辆车时，在顶栏切换。没有数据时，页面会说明先抓包再采集。

回放使用本机轨迹，不把坐标发给外部路线服务。

## 7. 备份和换机器

加密备份整个 `data/`，口令不要和会话文件放在一起：

```bash
BACKUP_PASSPHRASE='你的口令' npm run backup
```

页面的「数据」也可以导出加密数据包。数据包是版本 3，包含 `data/vehicles/` 里各车的归档，不包含数据库。导入只接受这一版，导入前会先写一份加密备份到 `backups/`。导入完成后逐车重建数据库。整目录备份 `npm run backup` 含数据库，不能从这一页导入。

在新机器上：安装依赖，导入数据包，打开页面。

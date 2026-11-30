# 充电记录导出

充电和行程分开采集、分开归档。只调用已经确认的只读接口。不调用启动充电、停止充电、解锁充电枪、预约或支付接口。

## 命令

导出前先 `npm run capture:session`，并在 App 里打开充电记录页，让 `session.json` 的 `domains.charge` 留下列表样本和该路径自己的请求头。缺少样本时，命令只提示重新打开充电记录页面。

```bash
npm run collect:charge
npm run collect:charge:fresh
npm run collect:charge:probe
npm run project
```

`:fresh` 先启动，再在手机上打开充电记录页。`:probe` 只拉会话中那一辆车的 2 页，不拉月统计，写到 `/tmp/garage-charge-probe/vehicles/<vid>/`。采集结束后运行 `project`，每辆车的充电摘要进入它自己的 `garage.db`。`--vid` 只采名下的一辆；`--session`、`--out`、`--max-pages`、`--max-month-stats` 的含义见 [`local-export.md`](local-export.md) 的命令选项（充电没有 `--max-trips`）。

范围来自 `queryMonths`。列表按月翻页：`direction=1`，`beginMonth=YYYYMM`，下一页是上一个自然月。某个月没有记录时继续向前。点开一条记录没有单独的详情或曲线请求。

行程用 `npm run collect:trip`。两个命令各自写各自的目录。

## 输出

目录 0700，文件 0600。重复导出按 `chargeId` 覆盖同一条记录。

```text
data/vehicles/<vid>/raw/charge/months.json
data/vehicles/<vid>/raw/charge/month-stats/<YYYYMM>.json
data/vehicles/<vid>/raw/charge/list/<YYYYMM>.json
data/vehicles/<vid>/raw/charge/run.json
data/vehicles/<vid>/garage.db
```

列表项已经包含 App 展示的全部字段，因此没有 `detail.json` 或 `curve.json`，也没有年统计目录。

`charge` 表里的开始时间是 UTC，并带 `Asia/Shanghai` 本地时间。电量、金额和时长保持接口原值。坐标、站点地址和金额只留在本机 `data/`。

覆盖率在 `coverage` 表：最早和最晚日期、去重后的记录数、月份范围内缺少列表文件的月数、列表页数、最近一次错误数。缺月份只记缺失，不从行程能耗补造。

页面上的充电记录在 `/charges`，按月份看列表和月统计。回放页只播放行程轨迹。

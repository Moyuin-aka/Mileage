<div align="center">
  <img src="frontend/public/favicon.svg" alt="Mileage icon" width="84" height="84">
  <h1>Mileage</h1>
  <p><strong>自托管资产成本追踪器，帮你看清一件东西真实的日均拥有成本。</strong></p>

  <p>
    <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-AGPL--3.0-blue.svg"></a>
    <img alt="Version" src="https://img.shields.io/badge/version-0.5.3-44cc7a.svg">
    <img alt="Docker" src="https://img.shields.io/badge/docker-GHCR-2496ED.svg?logo=docker&logoColor=white">
    <img alt="Self hosted" src="https://img.shields.io/badge/self--hosted-Docker%20Compose-111827.svg">
  </p>
  <p>
    <img alt="React" src="https://img.shields.io/badge/React-20232A.svg?logo=react&logoColor=61DAFB">
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6.svg?logo=typescript&logoColor=white">
    <img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF.svg?logo=vite&logoColor=white">
    <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind_CSS-06B6D4.svg?logo=tailwindcss&logoColor=white">
    <img alt="Hono" src="https://img.shields.io/badge/Hono-E36002.svg?logo=hono&logoColor=white">
    <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1.svg?logo=postgresql&logoColor=white">
    <img alt="Tauri" src="https://img.shields.io/badge/Tauri-24C8DB.svg?logo=tauri&logoColor=white">
  </p>

  <img src="docs/page.png" alt="Mileage dashboard" width="100%">
</div>

[English README](README.md)

## 部署

Mileage 通过预构建 Docker 镜像和发布版 Compose 文件分发，适合部署在自己的服务器、NAS、VPS 或家庭实验室机器上。

需要准备：

- Docker
- Docker Compose
- 一个浏览器或客户端能访问到的域名 / IP

创建目录并下载发布文件：

```bash
mkdir mileage && cd mileage
curl -fsSLO https://raw.githubusercontent.com/Moyuin-aka/Mileage/main/compose.release.yml
curl -fsSLO https://raw.githubusercontent.com/Moyuin-aka/Mileage/main/.env.example
cp .env.example .env
```

编辑 `.env`：

```bash
APP_PASSWORD=你的登录密码
API_TOKEN=一串足够长的随机密钥
POSTGRES_PASSWORD=一串足够长的数据库密码
FRONTEND_PORT=8088
```

需要随机密钥时可以用：

```bash
openssl rand -hex 32
```

启动：

```bash
docker compose -f compose.release.yml up -d
```

`compose.release.yml` 默认使用上面的 GHCR 镜像；本地没有镜像时，Docker Compose
会自动拉取。不需要在本地构建镜像。

发布版 Compose 使用：

```text
ghcr.io/moyuin-aka/mileage-api
ghcr.io/moyuin-aka/mileage-frontend
```

打开：

```text
http://localhost:8088
```

如果部署在远程机器上，把 `localhost` 换成你的服务地址，例如：

```text
https://mileage.example.com
http://192.168.1.10:8088
```

## 更新

```bash
docker compose -f compose.release.yml pull && docker compose -f compose.release.yml up -d
```

数据库迁移会在 API 启动时自动执行。数据保存在 Docker volume `pgdata` 中，升级前建议备份。

如果不想使用 `latest`，可以固定镜像版本：

```bash
MILEAGE_API_IMAGE=ghcr.io/moyuin-aka/mileage-api:0.4.0
MILEAGE_FRONTEND_IMAGE=ghcr.io/moyuin-aka/mileage-frontend:0.4.0
```

备份数据库：

```bash
docker compose -f compose.release.yml exec db pg_dump -U mileage mileage > mileage-backup.sql
```

## 客户端

网页端是主入口。Release 里也可以提供 macOS、Windows 和 Android APK 客户端包。

客户端本身不保存独立数据库。登录时填写：

- 服务地址：你部署好的 Mileage Web 地址，例如 `https://mileage.example.com`
- 专属密码：`.env` 里的 `APP_PASSWORD`

## 如何使用

1. 添加物品，填写购入价格、日期、类别、渠道、备注和可选残值。
2. 外币支付可以用内置参考汇率换算，并记录银行手续费。
3. 后续添加维修、换电池、配件、保修、保养等支出。
4. 每笔后续支出都可以选择是否计入总拥有成本。
5. 在详情页查看日均成本、动态残值、参考线和成本曲线。
6. 想换新时，用换购计算器比较未来两年的折价成本，并确认折旧假设。
7. 不再使用时，标记为退役或转手。

## 功能

- 记录电子产品、家电、家具、交通工具和其他耐用品
- 日均成本、年化成本、总投入、归档统计和成本曲线
- 后续支出记录，并支持逐条决定是否计入成本
- 使用中 / 已退役 / 已转手生命周期
- 订单截图、票据、付款页 OCR 辅助录入
- 基于 Frankfurter 的参考汇率换算
- 动态残值衰减模型和可选折旧档位
- 基于明确折旧假设的两年换购成本对比
- 旧设备处置：卖掉回血，或留作备用并计入其未来折价
- Light / Dark 模式，中英文界面
- 单密码自托管登录
- Tauri 客户端 MVP，可连接远程 Mileage 服务
- 资产关联：机身和镜头各自是独立资产、各自记账，用一层父子关联表示「属于同一套装备」，组合汇总不重复计数

## 关联资产

有些东西是一次购买组成的「一套装备」：机身加镜头、主机加显示器。把镜头记成机身的后续支出，等到卖镜头那天就崩了——回收金额无处可放，机身的历史成本还会被改写。

Mileage 的做法是把它们建成两个资产，再用一条关联连起来：

- 每件资产保留自己的购入价、后续支出、残值、出售记录和生命周期。建立或解除关联都不会改动任何一侧的财务数字。
- 关联只有一层：已经有上级的资产不能再有下级，已经有下级的资产不能再有上级，因此不存在循环。
- 一件资产最多一个上级。重新关联、解除、转移到另一套装备都是同一个原子操作，解除的记录会保留为历史。
- 父资产出售、退役或删除，都不会连带处理子资产。出售子资产时回收金额记在子资产自己身上，父资产不受影响。
- 组合汇总（累计投入 / 当前残值 / 已回收 / 净持有成本）全部由各成员自己的账本累加得出。已售成员的回收金额算进「已回收」，不再计入当前残值。这里刻意不提供组合日均成本——各成员持有天数不同，相加再相除没有意义。

已有的「配件」类后续支出保持原样，不会自动迁移成资产：那样有重复记账的风险，是否转换交给人决定。


## 换购比较逻辑

Mileage 会把三个概念分开：

1. 历史日均成本

```text
日均成本 = (购入价格 + 计入成本的后续支出 - 回收金额) / 持有天数
```

已转手物品使用实际转手价格作为回收金额。未转手物品使用残值；如果电子产品没有手填残值，可以走动态残值模型。

2. 动态残值

```text
V(t) = P * (1 - r) ^ (t / 365)
```

`P` 是购入价，`r` 是年化折旧率，`t` 是已使用天数。Mileage 提供 12%、23%、38% 三个年折旧档位，未指定时统一采用 23%。档位和自定义折旧率由用户选择，不根据名称或备注猜测；模型没有固定金额的残值下限。手填残值（包括 0）优先于模型，已转手资产优先使用实际售价。

3. 换购情景比较

计算器比较未来两年继续使用与换新后的折价成本。旧设备从页面当前估值继续折旧；新设备的假设年折旧率可以单独填写。保留旧设备时，换新方案也计入旧设备同期折价。计算不包含未来新增维修等费用，不自动判断是否应该换机。

日均成本曲线是保持当前净成本不变的摊薄情景，不代表历史估值记录或未来折价预测。资产退役或转手后，持有天数和曲线停在对应日期。

是否换新仍取决于实际需求和当前状况。系统不从备注关键词推断故障，也不根据持有时长、历史维修费或成本曲线给出换机建议。

## 本地开发

```bash
cp .env.example .env
cd frontend && npm install && npm run build && cd ..
docker compose up --build
```

成本规则位于 `backend/src/costs.ts`，API 与前端直接共用这一纯函数模块；前端构建需要完整仓库。已有迁移保持不变，008 仅结束旧版本遗留的已删除资产关联，不删除账目或关系历史。

本地验证：在 `backend` 运行 `npm run typecheck` 和 `npm test`。设置 `TEST_DATABASE_URL` 为专用测试库地址后，测试会在临时 schema 中验证 PostgreSQL 日期、删除、回滚、旧关联修复和并发行为；CI 已包含这些检查。

浏览器回归脚本为 `frontend/test/regression.py`，会创建并清理自己的测试资产。先在隔离环境启动 API（端口 18082，测试密码 `mileage-browser-test`）和前端（`VITE_API_BASE_URL=http://127.0.0.1:18082 npm run dev -- --port 5178`），然后从仓库根目录运行：

```bash
python3 -m venv /tmp/mileage-e2e
/tmp/mileage-e2e/bin/pip install -r frontend/test/requirements.txt
/tmp/mileage-e2e/bin/python -m playwright install chromium
/tmp/mileage-e2e/bin/python frontend/test/regression.py
```

可用 `MILEAGE_WEB_URL`、`MILEAGE_API_URL` 和 `MILEAGE_TEST_PASSWORD` 覆盖测试连接配置；`MILEAGE_CHROMIUM_PATH` 可指定已有的 Chromium 可执行文件。

## License

Mileage is licensed under the [GNU Affero General Public License v3.0](LICENSE).

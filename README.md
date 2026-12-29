# 抖音收藏夹下载（douyin-collection-downloader）

批量下载当前抖音账号中**某一个指定收藏夹的全部作品**。

## 需求行为

- 以抖音 **作品 ID** 持久去重，重复运行只下载新增或缺失的作品。
- **所有收藏夹共用同一个下载目录**（`下载/`），同一个作品只会存一份，不会因为出现在多个收藏夹里被重复下载。
- 普通视频保存到 `下载/视频/`。
- 普通图集保存原始图片；实况/动态图集仍按图集处理，并将图片自带的动态视频保存为 `001_动图.mp4`。
- 下载通过 `.part` 临时文件原子落盘；中断后重跑不会把残缺文件当成成功。
- 失败作品不会写入完成记录，重新运行即可重试。
- 旧版按收藏夹分目录（`下载/<收藏夹名称_ID>/`）保存的文件，下次运行时会**自动合并**到共用目录：字节完全相同的重复文件只保留一份，内容不同的同名文件自动加 `_1`、`_2` 后缀，不会覆盖。

## 图形界面（推荐）

双击 **`启动界面.cmd`** 打开图形界面（Electron + React，界面是独立窗口，Python 只负责干活）：

- **刷新收藏夹**：列出账号中的收藏夹，并显示每个收藏夹在本地已完成的个数。
- **开始下载**：在左侧选中收藏夹后点「开始下载」。拉取条数、并发数、重试次数、
  下载后是否按作者归类、是否只统计不下载，都在右上角 **设置** 里调整（详见下文）。
  下载过程中进度条和状态栏实时更新，日志区显示每一页的读取进展。
  默认的「只下没下载的」会让它翻到最近一批都已下载过就停下，不用每次扫全量，见下文设置表。
- **下载任务**：右侧第二个标签页逐条显示每个作品的状态（等待 / 下载中 / 完成 / 失败 / 已取消）
  和失败原因，点 **停止** 后正在下载的作品会下完、还没开始的不再开始。
- **已下载作品**：右侧列出本地已完成的作品（标题、作者、类型、文件数、完成时间），
  可按标题或作者搜索、翻页，双击在应用内打开这个作品（会跳到资料库的详情）。
  上次读取过的收藏夹列表会离线保存，下次打开界面不用联网也能查看。
- **按作者归类**：不用重新下载，对本地已有文件按作者重新归类（作者信息跨收藏夹合并计算）。
- **资料库**：右侧第三个标签页直接浏览 `下载/` 里的真实内容 —— 卡片带封面（视频取首帧、
  图集取第一张图），可以按「作品 / 作者」两种视角看，按标题或作者搜索，按 全部 / 视频 / 图集 过滤。
  作者视角下可以勾「隐藏 ≤2 个作品」，只看攒了 3 个以上作品的作者，还能按「作品数量 / 最后更新」排序；
  作品视角下可以勾「只看未归类」，只看还在 `视频/`、`图集/` 里、还没进 `作者/<昵称>/` 的作品。
  点卡片看详情：图集列出所有图片，点任意一张是全屏看图（← → 翻页、Esc 关闭）；
  视频在应用内播放；点作者名跳到该作者的全部作品。**查看全程不离开应用**。
  详情里可点「♡ 收藏」加入收藏，作品视角工具栏可勾「♡ 只看收藏」。
  封面缩略图缓存在 `data/thumbs/`（按作品 ID 存，归类移动文件不会失效）；下载时默认边下边抽视频首帧，
  也可以点工具栏的 **「抽视频首帧」** 手动把还没缓存的视频封面批量抽完；批量抽帧在独立的隐藏后台进程里跑，不占界面主线程，抽的时候窗口照常能用，按钮旁会显示进度条和「已处理/总数」。

- **打开目录**：在资源管理器里打开共用的下载目录（唯一会用外部程序的地方）。
- 右上角 **设置** 里还有清除登录数据（需要重新扫码）。

### 设置

点右上角 **设置** 打开对话框，保存后立即生效，并记在 `data/gui_settings.json` 里：

| 项目 | 说明 |
|---|---|
| 拉取条数 | 滑杆，0–5000（步长 50），拖到最左端 = 全部作品（较慢）；默认 100。是「最多往后翻到第几个作品」的上限 |
| 只下没下载的 | 默认开。按时间倒序翻页，遇到连续 36 个作品都已下载过就停止翻页，不再等扫完；关掉则翻满「拉取条数」再逐个跳过 |
| 并发数 | 1–6，默认 3 |
| 失败重试 | 1–10，默认 3 |
| 下载后按作者归类 | 默认开；同作者 ≥3 个作品才移动 |
| 下载时自动缓存视频首帧 | 默认开；纯视频作品下载完就把封面首帧抽好存缓存，浏览资料库时不用等；归类移动文件也不影响缓存 |
| 只统计不下载 | 先看会下多少作品，不写文件 |
| 外观 | 浅色 / 深色，立即生效 |
| 清除登录数据 | 删除 `browser_data/`，下次需要重新扫码 |

界面的默认值和命令行一致（并发 3、重试 3、下载后自动按作者归类），多进程同时运行请避免。

## 安装与使用

仅支持 Windows 10/11（需已安装 Chrome 或 Edge 浏览器）。

### 方式一：免安装绿色版（推荐）

1. 在 GitHub [Releases](../../releases) 下载 `douyin-collection-downloader-v*-win-x64.zip` 并解压到任意目录（不要放在 `C:\Program Files` 等只读目录）。
2. 直接双击 **`douyin-downloader.exe`** 启动，无需安装 Python 或 Node.js。
3. 首次刷新收藏夹或下载时，在弹出的浏览器窗口中扫码登录抖音；之后会复用目录内的 `browser_data/`，下载文件与状态库同样保存在程序目录旁（`下载/`、`data/`）。

### 方式二：从源码运行

1. 安装 [uv](https://docs.astral.sh/uv/getting-started/installation/)；也可以在 PowerShell 中执行 `winget install --id=astral-sh.uv -e`。
2. 下载并解压本项目，在项目根目录建环境、装依赖：

   ```bat
   uv venv --python 3.11 .venv
   uv pip install --python .venv\Scripts\python.exe -r requirements.txt
   ```

3. 安装 Node.js 20 以上版本，构建界面（只需一次）：

   ```bat
   cd ui
   npm install
   npm run build
   ```

4. 双击 **`启动界面.cmd`** 打开界面。
5. 浏览器首次出现时扫码登录抖音；以后会复用登录状态。
6. 在界面里选收藏夹，点「开始下载」。

习惯了命令行也可以用同一套下载（`下载/` 和状态库与界面完全共用）：

```powershell
.\.venv\Scripts\python.exe douyin_collection_downloader.py --list
.\.venv\Scripts\python.exe douyin_collection_downloader.py --collection "收藏夹名称"
```

也可以直接双击 **`启动界面.cmd`**。

## 项目结构

| 路径 | 作用 |
|---|---|
| `douyin_collection_downloader.py` | 命令行入口 + `run_downloads`（下载主流程） |
| `douyin_api.py` | 用 DrissionPage 驱动 Chrome 读收藏夹/作品列表 |
| `downloader_core.py` | 作品模型、文件规划、下载、完成状态库（SQLite） |
| `reorganizer.py` | 按作者归类、旧目录合并 |
| `app_settings.py` | 界面与服务端共用的配置与设置读写 |
| `server.py` | 本地 HTTP 接口，给界面用（`--port 0` 随机端口，`--self-check` 冒烟） |
| `ui/` | Electron + React + Tailwind 界面（`ui/electron/main.cjs` 是 Electron 主进程） |

## 开发界面

```bat
cd ui
npm run build          :: 构建到 ui/dist（启动界面.cmd 用的就是它）
npm run dev            :: Vite 开发服务器（改前端即时热更新）
:: 另开一个窗口，把开发服务器地址传给 Electron：
set VITE_DEV_SERVER_URL=http://localhost:5199
.venv\Scripts\python.exe server.py --self-check
```

## 命令行

```bat
.venv\Scripts\python.exe douyin_collection_downloader.py --list
.venv\Scripts\python.exe douyin_collection_downloader.py --collection "风景"
.venv\Scripts\python.exe douyin_collection_downloader.py --collection "风景" --dry-run
```

常用选项：

- `--workers 3`：并发下载数，允许 1–6。
- `--retries 3`：每个文件的重试次数。
- `--page-delay 1.0`：读取收藏夹分页的间隔秒数。


## 作者目录创建规则

同一作者在所有收藏夹里累计达到 **3 个不同作品** 时，才会创建 `作者/<作者昵称>/` 目录并归类该作者的作品；只有 1–2 个作品时不创建。图集无论包含多少张图片或动图，都只按 1 个作品计算。因为所有收藏夹共用一个目录，同一作者散在不同收藏夹的作品会归到同一个作者目录里。

## 界面主题

在 **设置** 的「外观」里选浅色或深色，立即生效；选择记在 `data/gui_settings.json` 的 `theme` 字段，下次启动沿用。

## 弹窗「获取打开此'bytedance'链接的应用」

抖音网页里「打开 App」类的按钮会请求 `bytedance://` / `douyin-pc://` 协议。这两个协议本机没有
注册处理程序，Windows 找不到能打开它的应用，就弹「获取打开此'bytedance'链接的应用」并引导去微软商店。

本机已用 `_noop_protocol.vbs`（一个立即退出的空脚本）接管这两个协议，只写
`HKCU\Software\Classes\`，不需要管理员权限，也不影响登录和下载。换机器要重新接管时，
把 `%CD%` 换成项目根目录后在 cmd 里执行：

```bat
for %P in (bytedance douyin-pc) do (
  reg add "HKCU\Software\Classes\%P" /ve /d "URL:%P Protocol" /f
  reg add "HKCU\Software\Classes\%P" /v "URL Protocol" /d "" /f
  reg add "HKCU\Software\Classes\%P\shell\open\command" /ve /d "wscript.exe \"%CD%\_noop_protocol.vbs\" \"%1\"" /f
)
```

还原：

```bat
reg delete "HKCU\Software\Classes\bytedance"  /f
reg delete "HKCU\Software\Classes\douyin-pc" /f
```

## 登录状态

登录数据保存在本目录的 `browser_data/`，已由 `.gitignore` 排除，不会上传。首次运行时扫码登录即可。

如果要复用其他安装目录中的登录状态，可以在启动程序前设置 `DOUYIN_SOURCE_PROFILE`，例如：

```bat
set "DOUYIN_SOURCE_PROFILE=D:\旧目录\browser_data"
启动界面.cmd
```

若登录失效：关闭程序和它打开的 Chrome，删除本目录 `browser_data/`，重新运行并扫码。

> 仅下载你有权保存的内容，并遵守平台规则与版权法律。

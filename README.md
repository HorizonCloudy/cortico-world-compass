# 扩展指南针 · Cortico World Compass

用一句话找 Cortico 扩展，查看用途与接入条件，按包名在市场里找到同一个条目。适用于 Cortico World API 6。当前正式版为 `0.1.26`。

[网页版](https://moyuntong.github.io/cortico-world-compass/) · [版本记录](CHANGELOG.md) · [开发者指南](docs/extension-author-guide.md)

## 在 Coo 里用

安装 `cortico-world-compass` 并启用 World ID `compass`。在现有对话中说「帮我找能接入微信和 QQ 的扩展，告诉我在市场搜什么」。Coo 使用支持工具调用的现有模型，指南针按需求返回名称、完整包名、版本、简介和需要注意的条件。想打开桌面入口时说「打开扩展指南针」。

打开 Coo 的扩展指南针面板也可以直接输入「我是 Mac，想接入微信和 QQ，还想把群语音转成文字」。一次最多处理 8 项需求。相同需求会合并。没有匹配的项目会单独显示。多个扩展同名时，点击包名复制完整 ID，点击天平并排对比。兼容筛选默认开启，切换平台可查看其他系统的候选。

市场介绍和工具声明由扩展作者提供。未声明系统限制、未标出某种权限或费用，都不能证明实际环境一定适用。请查看详情中的接入要求与权限说明。Coo 面板可校验并请求安装 World 和模型供应商，确认之前会显示包名与版本。独立网页和桌面入口支持下载。搜索与关注本身都不会安装或升级扩展。

## 发现与投稿

「探索」保留原来的搜索和分类。「发现」可以翻看真实截图、播放演示、按类别筛选，以及进入详情、收藏或关注。市场已有的截图自动展示。作者可以填写使用场景、附图和视频，在本机预览，再通过 GitHub 公开议题提交。维护者审核后才会标为「作者自荐」。展示不影响搜索、推荐榜或下载榜。

维护者使用 `npm run showcase -- editor` 生成独立审核台。进入发现页时读取仓库主分支的公开清单，读取失败时保留可用内容。图片来自官方市场或固定版本的 GitHub 文件。视频需要点击后才加载，哔哩哔哩和 YouTube 在新页面打开。详见[投稿与下架说明](docs/author-showcase.md)。

## 收藏与关注

- 星标用于收藏。铃铛用于关注新稳定版，可以单独使用，也可以同时开启。
- 进入「我的」默认显示「全部」，包含收藏和只点过铃铛的关注。两者同时开启的扩展只显示一次，未读更新在前。这里不沿用探索页的兼容性与认证筛选。点击「取消关注」可单独停止跟踪。关注记录以当时的版本为起点，「标为已读」会推进这个版本。取消关注只移除该包的跟踪记录，收藏仍保留。下架条目仍能移除。
- Coo 面板和由同一部署打开的桌面入口共享部署配置。多人共用一个部署时，也会共用这份列表。普通网页和单文件预览分别使用当前浏览器的本地存储，无法给 Coo 发送提醒。
- 「我的」可关闭关注更新的聊天提醒。已安装扩展的开关独立，两者共用检查间隔，默认 24 小时，可设置 1–168 个整小时。检查使用公开市场数据。同一个包的同一个版本只通知一次。预发布、回退和已知不兼容的已安装更新会跳过。
- 更新事件 `compass.extension_update_available` 以 `piggyback` 交给 Coo，随下一批事件送达，不单独唤醒模型。Coo 决定实际说法和时机。一次事件最多列出 12 项，其余显示数量。未读列表与聊天去重互相独立。

## 四个榜单

| 榜单 | 依据 |
| --- | --- |
| 热门下载榜 | 近 30 天 npm 下载量，从高到低 |
| 近期黑马榜 | 官方新品窗口内首次发布，按近 7 天 npm 下载量排列 |
| 作者推荐 | 指南针作者手选、排序并填写理由，初始为空，对其余榜单和搜索无加权 |
| 轻量榜 | 有工具的 World，按工具定义与环境提示词的官方估算 token 总数升序，排除高消耗、弃用、已替代和数据不全的条目 |

下载榜默认展示前 60 名，在榜内搜索可查到更靠后的候选。系统和官方认证筛选会改变可见范围。已知 0 次下载保留为零，未取到的统计保持未知。Coo 定期检查，默认间隔 6 小时，可单独刷新。指定 UTC 日期的 npm 下载、npm 搜索的滚动统计和官方目录快照分开处理。来源不齐时沿用上一份完整榜单，首次没有完整榜单时仅给出无名次预览。独立网页随市场目录刷新。实际模型开销还取决于调用次数、上下文与模型计价。

## 检索与费用

`compass_recommend` 接受 1–1000 字符的 `query`。可以直接说「接入微信和 QQ」。Coo 在已有的对话中可将别称和复杂表达整理成可选的 `needs` 数组，最多 8 个短语，每项最多 96 字。可识别的完整包名、系统和限制条件仍以原句为准。`compass_compare` 用于同类或指定扩展对比，两者支持 `compatibleOnly: false`。`compass_check_idea` 检索相近的开发想法。三个只读工具返回精简 JSON，每次最多 3200 个 UTF-16 代码单元。这个单位与模型计费 token 不同。

页面用当前目录构建索引，先保护完整包名、显示名及其内部标点，再识别并列需求。匹配使用名称、关键词、标签、作者、简介以及工具和事件声明。名称索引随目录更新，无需逐项登记新扩展。现有主题与能力核对规则仍负责分组、区分能力和提示缺口。目录未出现的外号，纯本地检索可能不认识。此时可复制问题去问 Coo。

页面搜索在浏览器执行。聊天检索由 Coo 调用本地工具，沿用已有的对话模型。指南针没有额外的大模型请求，也无需再填 API Key。普通 Coo 对话及工具回执仍会计入所用模型的上下文。工具是否被选择取决于 Coo 的模型和配置。

- 聊天工具先用内置索引。启用后后台读取官方市场的 `index.json` 和 `catalog.json`，成功后缓存 6 小时，失败后保留可用目录。搜索文本和收藏列表不会发送给目录源。
- Coo 面板读取宿主市场的 World、Provider 和 Bot 列表。三类均取齐后才替换目录。独立网页读取公开索引，断网时可用随包快照。同版本的增强声明用于补充工具、事件和上下文资料。
- 公开来源包括 [Cortico 扩展索引](https://github.com/Pal-AI-Lab/cortico-extensions)、npm 及扩展作者的 GitHub 讨论。页面会按需请求图标、截图、讨论与下载内容。单文件预览使用内置分类图标和快照。

## 本地开发

需要 Node.js 22.18 或更高版本。首次从源码安装依赖后先构建再测试。

```sh
npm ci
npm run verify
npm run preview
```

默认预览地址为 [127.0.0.1:4173](http://127.0.0.1:4173)，可用 `PORT` 改端口。运行 `npm run preview:file` 可生成可直接打开的 `dist/compass-offline.html`。静态网页部署仅需 `dist/index.html`、`client.js`、`style.css` 与三份数据 JSON。宿主面板使用 `package.json` 指向的带内容哈希的 JS、CSS。

```sh
npm run index
npm run index -- --refresh
npm run index -- --offline
npm run verify
npm pack
```

索引器按版本复用包声明和历史缓存。强制刷新会重新读取源站，离线重建依赖已有的 `.cache/`。缓存目录早于当前快照时会停止写入，避免拉取新代码后用旧缓存覆盖新条目。在 Cortico 源码仓库中运行 `pnpm describe:extension <指南针目录>` 和 `pnpm check:extension <指南针目录>` 生成和校验契约。变更面板后更新包版本并重新构建。

macOS 浮窗的源码为 `overlay/main.swift`。在 Apple Silicon 上执行 `xcrun swiftc -O -target arm64-apple-macos12.0 overlay/main.swift -o overlay/compass-overlay-macos` 可更新随包程序。原生入口不可用时回退到浏览器。

桌面入口在运行 Cortico 的主机上打开。包内提供 macOS arm64 辅助程序。Windows x64 浮窗使用系统 .NET Framework 4.8 和 WebView2。辅助程序缺失或启动失败时尝试 Edge 应用窗口及系统浏览器，Linux 使用默认浏览器。

## 编辑作者推荐

运行 `npm run picks -- editor`，打开生成的 `dist/author-picks-editor.html`。选择扩展、填写推荐理由并排序，导出后将文件保存为 `data/author-picks.json`，然后运行 `npm run verify`。浏览者只能看到随版本构建的名单。编辑器和未导出的草稿都不随 npm 包或网页版发布。

也可以在仓库根目录用以下命令管理名单，尖括号部分替换为实际内容。

```sh
npm run picks -- list
npm run picks -- set "<完整包名>" "<推荐理由>"
npm run picks -- move "<完整包名>" 1
npm run picks -- remove "<完整包名>"
```

## 数据和许可

Coo 持久化字段位于部署 `config.json` 的 `worlds.compass` 下，包括 `favorites: string[]`、`following: {id, version}[]`、`notifyFollowed`、`notifyUpdates` 和 `updateIntervalHours`。去重文件为部署数据目录下的 `notified-updates.json`，只记录上次检查时间与各包已通知版本。浏览器单独保存视图选项，普通网页的收藏与关注键为 `compass:library:v1`。目前无账号同步、自动过期或个人列表导出功能。

指南针源码使用 MIT 许可证。[图标许可](ASSETS_LICENSE.md) 及第三方市场介绍、工具声明、图标和讨论等内容分别保留原作者权利。原生浮窗实现参考同作者的 [Daily Tarot](https://github.com/Moyuntong/cortico-world-daily-tarot)。

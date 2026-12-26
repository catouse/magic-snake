# 百变魔尺 · 36 段

[打开百变魔尺](https://magic-snake-cvh.pages.dev/)

给弥鹿 MiDeer MD2429 的本机跟练应用。把实物摆直，深蓝头在左、绿头在右，三角面朝上。第一次可以选 **1 号「鱼」**，5 步拼完。熟悉后试 **11 号「恐龙」**，练习立体转向。

[接着拼](docs/previews/continue.png)　[分步动画](docs/previews/learn.png)　[数接缝](docs/previews/seams.png)　[双图卡和缺卡](docs/previews/archive.png)　[对照原卡](docs/previews/compare.png)　[双尺分色图](docs/previews/clue.png)　[双尺合拢](docs/previews/slide.png)　[自由创作](docs/previews/editor.png)

| 图鉴 | 当前内容 |
| --- | --- |
| 全部卡片 | 42 个卡号，41 张实拍，35 号保留「缺失」 |
| 单尺随卡教程 | 35 张卡的 38 幅图案，含全部一至三星图案 |
| 双尺随卡教程 | 37 至 42 号，36 段和 24 段各一把。6 套共 215 步，每套另有单尺改编版 |
| 拓展造型 | 23 个改编版和 11 个新造型，含小猫、长颈鹿、蝴蝶、星星 |
| 可跟练合计 | 72 套单尺、6 套双尺，共 78 套、1,775 步 |

原卡只有成品图。跟练路线由照片中的轮廓、配色和连接关系推导，背面排法可能不唯一。8 号的名字根据反光处的英文 Frog 和中文笔画识读为「青蛙」。33、34、36 号每张卡的两幅图案分开记录。

[逐卡核对清单](docs/cards.md)包括原图、缩略图、步数、改编差异和双尺分色图。[验收记录](docs/verification.md)区分软件检查、实物试拼、孩子独立操作和 iPad mini 实机测试。

## 在 iPad 上使用

1. 在 iPad 的 Safari 中打开 [magic-snake-cvh.pages.dev](https://magic-snake-cvh.pages.dev/)。电脑上的 `127.0.0.1` 只供这台电脑预览。自行托管需要使用 **HTTPS**，参见 [Service Worker 的运行条件](https://developer.mozilla.org/zh-CN/docs/Web/API/Service_Worker_API)。
2. 在 iPad 的 Safari 中打开站点，点「分享」→「添加到主屏幕」。如果选项被收起，点「查看更多」。如有「作为网页 App 打开」，开启后再点「添加」。参见 [Apple 的 iPad 安装说明](https://support.apple.com/zh-cn/guide/ipad/ipad8f1f7a29/ipados)。
3. **从主屏幕图标联网打开一次。** 点右上角的设置按钮，等「本机与备份」显示「已准备好离线使用」。准备中或未下载完整时，请联网重新打开。
4. 打开飞行模式，退出后从主屏幕重开，试一个之前没看过的教程。安装、实机流畅度和触控表现需要在目标 iPad 上核对。

应用无需登录或后端。资源都随静态包提供。站点包含玩具卡片的局部裁图。孩子的进度、作品和备份保存在本机，不上传到站点。

## 跟着拼、挑战和创作

- **图鉴**　打开后优先显示上次的进度。可按星级选图，点「全部卡片」按原编号查找。选[「双尺」](docs/previews/pairs.png)可直接找 37 至 42 号。只有一把 36 段魔尺时，点图下的「36 段改编版」。两个版本可以互相切换，分别保存进度。
- **跟着拼**　先摆好起点。握住标出来的色块，只转箭头指的另一边。「转一格」是四分之一圈，「转半圈」是两格。找不到接缝时点数缝提示，跟着高亮从端头、上次转角或圆点位置数。可暂停、退一道或再数一次。
- **拼双尺**　原卡没有标出用尺数量。教程按两把尺的单段大小、六色顺序相同来推导。「看原卡」里的青绿色代表 36 段，橙色代表 24 段。先拼长尺，放在一旁，再把短尺摆直，重新数缝。最后按动画把两部分靠在一起，不用拆接关节。实物能否稳稳放住还要试拼。
- **看清折叠**　接缝两侧的色块保持清晰，固定端其余部分会稍微变淡。拖动看背面时，挡住握点、接缝或转动块的部分会变透明。双指缩放，点「回正」恢复示范角度。
- **核对**　默认演示一次。开「循环本步」会反复从本步开始，点「下一步」才前进。点右下角小图看这一步完成的样子。点顶部步骤可选和实物相同的中间形状，或从头开始。实物转不动时先停下，对照两端和上一道接缝。
- **看图挑战与闯关**　先给成品，随时可看提示或回到跟练。只有孩子点「我拼好啦」才记录完成。同一造型反复完成只计一次，使用提示不影响成就。四组徽章只需一把 36 段魔尺。第 4 组下方的「双尺加练」另计完成数。
- **创作**　点模型接缝或下方色条选位置，也可用左右按钮微调。尝试扭转，支持撤销、重做和重来。保存时可以取名，旋转过的观察角度会用作作品视角。省去整把尺回到原状态的重复尝试，保留需要给其他段让位的动作。保存后可像内置教程一样跟练。

## 本机保存与备份

进度、已完成造型和保存的作品写入本机 IndexedDB。成就由完成记录生成。未点「保存作品」的创作仍是当前页面中的草稿。

1. 打开「本机与备份」→「导出备份」，将 JSON 文件存到「文件」。内置图鉴和程序不占用备份空间。
2. 换设备、换站点或从 Safari 切到主屏幕应用时，可以从新环境的「恢复备份」选择 JSON 文件。[主屏幕应用和 Safari 的本地数据可能分开](https://webkit.org/blog/14787/webkit-features-in-safari-17-2/)。
3. 先核对作品、进度、完成数。**确认会整体替换当前记录**，请先导出想保留的数据。取消、文件损坏、版本不支持或写入失败时保留原记录。

系统清理存储、删除网站数据或移除应用可能导致记录丢失。建议定期把备份另存，尤其在换机或清理前。参见 [WebKit 存储策略](https://webkit.org/blog/14403/updates-to-storage-policy/)。

## 本机开发与验证

脚本直接运行 TypeScript。使用 `.node-version` 指定的 Node.js 版本，依赖版本由 `package-lock.json` 锁定。开发服务器不安装离线缓存，离线测试请使用正式构建。

```sh
npm ci
npm run dev
```

```sh
npm test
npm run audit:cards
npm run build
npm run preview -- --host 127.0.0.1 --port 45439 --strictPort
```

浏览器测试另开终端执行，使用独立的本机临时站点和浏览器环境。第一次运行如缺少浏览器，先安装对应的 Playwright 浏览器。

```sh
npx playwright install chromium webkit
npm run test:browser
npm run test:catalog
npm run benchmark
npm run benchmark -- --pair
```

### 维护教程

- [教程数据](src/data/catalog.ts)按图案保存卡号、名称、星级、转动序列、观察方向和核对备注。`card-34a`、`card-34b` 为同一卡的两个独立图案。改编版用 `variantOf` 关联原图。
- 双尺条目的 `pair` 保存短尺动作、两部分名称和[相对位置与合拢方向](src/model/pair.ts)。[跟练步骤](src/model/lesson.ts)在两段转动序列之间插入换尺，末尾加一次平移合拢。用 `stepCount` 计算总步数。分色图与成品图共用同一模型。
- 从各自的深蓝端数，关节 `j` 连接第 `j`、`j+1` 段，长尺有 35 道缝，短尺有 23 道缝。固定深蓝端一侧，轴朝绿色端一侧。`+`、`-` 表示正反四分之一圈，`=`、`~` 表示正反半圈。正向遵循右手定则。半圈两种转法的终点相同，经过的空间不同。
- [几何与运动](src/model/snake.ts)、[转动碰撞检查](src/model/collision.ts)和[示范视角](src/model/guide.ts)由内置课程和作品共用。成品、步骤选择与动画读取同一组关节状态。图鉴使用静态缩略图，进入 3D 画面后才加载 WebGL 渲染模块。
- 修改教程后运行 `node scripts/art.ts` 更新缩略图，再运行 `npm run audit:cards`、`npm test` 和 `npm run build`。新增随卡教程前要核对可见色块和轮廓，回放全部动作，检查遮挡，保留实物试拼记录。已有编号和步骤与本机进度相关，更新时注意兼容。

### 自动发布和更新

[catouse/magic-snake](https://github.com/catouse/magic-snake) 的 `main` 分支已连接 [Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/)。每次推送到 `main`，Pages 都会在仓库根目录执行 `npm test && npm run audit:cards && npm run build`，成功后发布 `dist/` 到 [正式站](https://magic-snake-cvh.pages.dev/)。其他分支不自动发布。可以从 GitHub 提交的检查结果查看对应的部署。

已安装的 iPad 联网打开时会检查更新。若「本机与备份」提示有新版，关闭这个站点的所有窗口，再从主屏幕打开。无需重新安装。离线时可继续用上次完整下载的版本。

### 静态托管

支持站点根目录或以 `/` 结尾的子目录。整体替换构建产物，保留相对路径、文件名和资源内容。使用正确的 HTML、JavaScript、CSS、Web App Manifest 和图片类型。建议 `sw.js`、`index.html` 每次重新验证。自动改写 HTML、重压图片等会导致资源完整性检查失败。

构建时生成带资源摘要的 `sw.js`。新版本完整下载后，在旧窗口全部关闭后启用。更新失败可继续用上一套完整资源。应用缓存和个人记录分开管理。

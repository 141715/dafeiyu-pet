# 大肥鱼 AI 陪伴桌宠 · 可移植源码副本

这是从当前运行的「大肥鱼」整理出来的**独立副本**，和正在运行的桌宠本体互不影响。  
本目录只放源码与说明；用到的图片单独放在**同级的 `../inm`** 目录里，所有文档里的图片引用都使用相对路径（`../inm/...`）。

![大肥鱼官方三视图](../inm/docs/official-tri-view.png)

## 目录结构

```text
deepY/
├─ YM/                              ← 本目录：源码与可运行插件副本
│  ├─ dsh-pet/                      ← 已打补丁的 dsh-pet 0.4.14 完整插件包
│  │  ├─ src/                       ← 插件 TypeScript 源码
│  │  ├─ lib/                       ← 插件构建产物（DSH 宿主/客户端入口）
│  │  ├─ runtime/electron-helper/   ← 桌面助手运行时代码（已含全部补丁）
│  │  ├─ assets/                    ← dsh-pet 自带的动画、表情、字体、默认配置
│  │  ├─ package.json · cordis.patch.yml · LICENSE
│  │  └─ README.md
│  ├─ patches/dsh-pet-0.4.14/       ← 我们所有自定义补丁的 diff、已打补丁文件、测试
│  ├─ config/main-config.jsonc      ← 大肥鱼的配置示例
│  ├─ 使用说明.html                  ← 图文说明（图片引用 ../inm/docs/...）
│  └─ README.md                     ← 本文件
└─ inm/                             ← 图片素材（与 YM 同级，不并入源码）
   ├─ assets/                       ← 从插件素材中整理出的图片：memes、pic、logo 等
   ├─ docs/                         ← 说明页面用的图：official-logo / official-tri-view / icon
   └─ 图片清单.json                  ← 所有图片的相对路径清单
```

`YM/dsh-pet/assets` 里的图片是插件运行时**必须保留的包内相对资源**（表情包/图片/动画通过插件自己的相对路由读取），所以不能删掉；`../inm` 是按你的要求另外复制出来的一份图片库，和源码目录分开，供查看、换图、再次分发。两处互不依赖、没有绝对路径链接，也不会改动正在运行的桌宠。

## 已包含的自定义功能

- 右键「识别桌面」：截当前屏 → 带图提问 → 简短回答。
- 常驻对话窗（发送后不自动关闭，手动 `×`/`Esc`/点窗外关闭；保留最近对话）。
- 发送消息时自动附当前屏幕截图（不手动附图时）。
- 后台自动看屏主动搭话（**仅在鼠标静止 ≥800ms 时截屏**；游戏/视频动态画面 3 秒节拍，静态新内容稳定 3 秒触发；右键可开关）。
- 15 分钟无直接互动 →「吃白饭」，20 分钟 → 自己玩游戏循环。
- 对话/碎碎念/看屏使用 `deepseek-account / deepseek-flash`（DeepSeek 账号路由）。
- 余额查询走 `deepseek-account`（DSH 登录账号的钱包），不用 API Key。
- 每半小时报时（`:00` / `:30`）；每天 08:00 / 12:00 / 20:00 天气播报；官方气象预警与暴雨、结冰、升温/降温等提醒。
- 详细配置与补丁源码在 `patches/`；当前本机部署说明在运行本体那边，不在本副本中。

## 在另一台 Windows 电脑上使用

1. 把 `YM` 和 `inm` 两个文件夹**一起**复制到另一台电脑的同一个父目录下，保持同级关系（不要只复制 `YM`，否则 `使用说明.html` 的图片会找不到）。
2. 那台电脑需要先安装 **DeepSeek Harness (DSH)**，并登录可用的模型账号。它不是独立 exe；本副本是 `dsh-pet` 插件工程。
3. 在 DSH 的插件管理里安装原版 `dsh-pet@0.4.14`（如果还没装），然后关闭 DSH。备份目标 profile 的 `node_modules/dsh-pet`，再用本目录的 `YM/dsh-pet` 整个替换它（目录名保持 `dsh-pet`）。启动 DSH 后它会按自己的插件机制加载 `lib/index.js` 和 `runtime/electron-helper`。
4. 配置：把 `YM/config/main-config.jsonc` 复制/合并到目标机器 DSH 数据目录的 `dsh-pet/main-config.jsonc`。如果目标账号没有 `deepseek-account` 这个 provider，就把 `chatModel`、`whisperModel`、`balanceProvider` 删掉（或改成那台电脑上可用的 provider），让桌宠跟随当地 DSH 的模型；`pets` 的 `display`/`position` 可按屏幕调整。
5. 第一次启动可能按原版 dsh-pet 机制下载 Electron 桌面助手运行时，需要联网；天气/预警也需要访问 `uapis.cn` 和 `open-meteo.com`。DSH 本身建议用能运行 `dsh-pet@0.4.14` 的版本。
6. 验证：右键大肥鱼 →「对话」；发送一句消息应自动带当前屏幕并要求简短回复。自动看屏只在光标静止时截屏；如果你觉得耗电/耗额度，可在右键菜单关闭「自动看屏搭话」。

## 相对路径说明

- `使用说明.html` 中图片使用 `../inm/docs/...`，在本副本内是相对路径。
- `dsh-pet` 运行时代码中的模块引用都是相对 `require`/`__dirname` 或插件内部 HTTP 路由，不写带盘符的绝对路径。
- `patches/.../persistent-chat-test/page.html` 的脚本引用已改成 `../../../dsh-pet/runtime/electron-helper/shared-core.js`。
- 已扫描本副本的 `.js/.cjs/.html/.md/.json/.jsonc/.yml/.css/.txt`，除上述测试引用外没有发现指向原来本机的绝对路径（图片清单里的路径全部是相对路径）。

## 校验

- `dsh-pet` 完整副本：1372 个文件，约 77.3 MB。
- `inm` 图片库：44 张图片，约 7.6 MB（`assets/` 来自插件素材，`docs/` 是说明图片）。
- 补丁、测试与原始/已打补丁 runtime 文件已放在 `patches/dsh-pet-0.4.14`。
- 本副本没有修改当前运行中的插件本体；它是独立复制出来的文件和一份可移植布置。

原版项目：`PC2005-cloud/dsh-pet`（MIT）。素材版权归原作者与社区权利人；详见 `dsh-pet/LICENSE` 与上游 README。

# 大肥鱼 AI 陪伴桌宠 · 可移植源码副本

版本：**A large blue fat fish1.2.1**（2026-12-17）
这是「大肥鱼」的可移植源码副本；和正在运行的桌宠本体互不影响。
本目录放源码、配置示例与说明；图片在同级 `../inm`，文档全部用相对路径引用（`../inm/...`）。

![大肥鱼官方三视图](../inm/docs/official-tri-view.png)

## 先看

- **[优化清单与安装配置-1.2.1](优化清单与安装配置-1.2.1.md)**：本次优化清单、从 GitHub 下载后的完整配置步骤、截图/隐私说明
- [使用说明.html](使用说明.html)
- [DeepSeek 网页端桥接说明](web-deepseek-bridge/README.md)
- [网页桥接 DSH 配置示例](config/cordis.patch.web-bridge.sample.yml)

## 1.2.1 内容

```text
YM/
├─ dsh-pet/                             已打补丁的 dsh-pet 0.4.14 完整插件
│  ├─ src/ · lib/                       TypeScript 源码与构建产物
│  ├─ runtime/electron-helper/           桌面助手运行时代码（含全部补丁）
│  ├─ assets/                            动画、表情、字体、默认配置
│  └─ package.json · cordis.patch.yml · LICENSE · README.md
├─ web-deepseek-bridge/                 NEW：DeepSeek 网页端本地桥接
│  ├─ main.cjs · package.json · icon.ico
│  ├─ start-bridge.vbs                  启动（会自动找 Electron）
│  ├─ install-autostart.vbs · uninstall-autostart.vbs
│  └─ README.md
├─ config/
│  ├─ main-config.jsonc                 桌宠配置示例（已切到 deepseek-web；记忆 100 轮）
│  └─ cordis.patch.web-bridge.sample.yml
├─ patches/dsh-pet-0.4.14/              补丁 diff、已打补丁文件、测试
│  └─ web-no-fallback/                  NEW：防生成失败回退计费账号的补丁与原文/新文件
├─ 优化清单与安装配置-1.2.1.md
├─ 使用说明.html
└─ README.md

../inm/                                 图片素材（与 YM 同级）
├─ assets/ · docs/ · 图片清单.json
```

`dsh-pet/assets` 中还保留插件运行时必需的包内素材；`../inm` 是另外整理的图片库，供查看和分发。两处互不依赖。

## 1.2.1 的模型与配置

- `chatModel`、`whisperModel`：`deepseek-web / deepseek-web-chat`
- 网页桥接端：`http://127.0.0.1:11436/v1`，独立 Electron profile 保存 `chat.deepseek.com` 登录
- `chatMemoryRounds: 100`（默认原为 10；1 轮=1 问 1 答，最多 200 条消息）
- 余额：`balanceProvider: deepseek-account`（只查钱包，不调用语言模型）
- 不再使用第三方 `ri1`；不再让桌宠对话走 `deepseek-account / deepseek-flash`
- 已加防回退补丁：显式配置模型失败时直接报错，不悄悄改走计费账号
- 最小化/关闭桥接窗口会转入透明后台（不是退出）；通过 CDP 读取网页 SSE 正文，后台/最小化时也能正常回复
- 同时到达的请求排队（最多 4 个、15 秒）；启动 VBS 为纯 ASCII，避免 Windows Script Host 中文乱码报错

**注意：**网页端仍是它自己的免费额度，不是无限；网页端限流、验证码、改版可能让桥接暂时失效。
这是非官方浏览器自动化，不是 DeepSeek 官方 API。DSH 自身默认模型/普通 DSH 对话不受本包影响，仍按你 DSH 的设置计费。

## 另一台 Windows 电脑怎么用

完整步骤见 **[优化清单与安装配置-1.2.1](优化清单与安装配置-1.2.1.md)**，摘要：

1. 把 `YM` 与 `inm` 放同一父目录（保持同级）；安装 **DSH 桌面版** 与官方 `dsh-pet@0.4.14`。
2. 退出 DSH，备份 profile 的 `node_modules/dsh-pet`，用本目录 `YM/dsh-pet` 整个替换它。
3. 把 `YM/web-deepseek-bridge` 复制到例如 `%USERPROFILE%\.dsh\web-deepseek-bridge`；双击 `start-bridge.vbs` 打开独立登录窗口，自行扫码/验证码登录；`/health` 的 `loggedIn` 应为 `true`。
4. 按指南把 `YM/config/cordis.patch.web-bridge.sample.yml` 的 `deepseek-web` 合并进 profile 的 `cordis.patch.yml` 的 `llm-pi-ai.providers`（已有其它 provider 不要覆盖）。
5. 把 `YM/config/main-config.jsonc` 复制到 `%USERPROFILE%\.dsh\dsh-pet\main-config.jsonc`（按你的 DSH 数据目录）。
6. 重启 DSH；右键大肥鱼 →「对话」测试。要开机自启，双击 `web-deepseek-bridge\install-autostart.vbs`。
7. 旧版的 `memory.json`、待办/笔记、附件可以保留；聊天历史自动兼容。缺 `deepseek-account` 余额 provider 时，删掉 `balanceProvider` 或把 `balanceEnabled` 设 false 即可。

详细字段、排障、升级、截图去向见 **[优化清单与安装配置-1.2.1](优化清单与安装配置-1.2.1.md)**。

## 数据与隐私

- 图片：`%USERPROFILE%\.dsh\attachments` 是附件主存储（内容哈希文件名）；`memory.json` 只存附件引用（attachmentId 等）。
- 网页上传：临时写到 `web-deepseek-bridge/tmp`，上传后立即删除；随后自动删除该次网页会话。
- 浏览器缓存/网页服务端日志按网页端规则可能仍存在；不能承诺服务端立即物理清除。
- 公开包不包含：`web-deepseek-bridge/profile/`（登录态）、聊天记忆、截图、日志、本机盘符/用户名路径、第三方 API Key。
- 运行时请勿把 `profile/` 提交到公开仓库——里面有你的 DeepSeek 网页登录态。

## 相对路径与校验

- 文档图片用 `../inm/docs/...`；测试页脚本用相对 `../../../dsh-pet/runtime/electron-helper/shared-core.js`。
- 本副本中的运行时代码使用相对 `require` / `__dirname` / 插件内部路由；桥接通过 `__dirname` 找 `main.cjs`、`icon.ico`。
- 本包公开文件已移除本机盘符、用户名、登录态、缓存、截图等；`inm` 图片清单全为相对路径。
- `dsh-pet` 完整副本：1372 个文件（与 1.2.1 运行版本逐文件哈希一致，除了为便携性处理过的桥接新增文件与文档）。
- `inm`：45 个文件（43 png + 1 ico + 1 json），约 7.64 MB。

原版项目：`PC2005-cloud/dsh-pet`（MIT）。素材版权归原作者与社区权利人；详见 `dsh-pet/LICENSE` 与上游 README。

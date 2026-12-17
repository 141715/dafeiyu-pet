# A large blue fat fish1.2.1

## 大肥鱼 AI 陪伴桌宠 · 可移植源码包

这是「大肥鱼」桌宠的 Windows 可移植源码包；需要 **DeepSeek Harness（DSH）桌面版** + `dsh-pet` 运行，不是独立 exe。
源码与说明在 `YM/`，图片素材在同级的 `inm/`，文档图片全用相对路径引用。

![大肥鱼官方三视图](inm/docs/official-tri-view.png)

## 1.2.1 最重要的变化

- **不再扣 DeepSeek API 账号 token**：对话、识图、碎碎念、自动看屏改走本地桥接的 **DeepSeek 网页端**（`deepseek-web / deepseek-web-chat`）。
- **网页端识图**已接通：截图上传网页、读取回复，之后自动删除该次网页会话。
- **防偷偷计费**：显式配置的模型失败后不再回落到 `deepseek-account`。
- **连续对话记忆 100 轮**（1 轮 1 问 1 答，最多 200 条消息）。
- **最小化/隐藏也能聊**：窗口不可见时从网页的 SSE 网络响应取答案，不再依赖页面是否显示；最小化/关闭会转透明后台，点托盘图标恢复。
- 网页桥接首次运行显示独立登录窗口，自己扫码/验证码登录；登录态只保存在本机 `profile/`，不随仓库分发。

> 网页端仍有自己的免费额度、限流、验证码；网页桥接是本地浏览器自动化，不是 DeepSeek 官方 API，不保证无限或永久免费。

## 从这里开始

- **[优化清单与安装配置-1.2.1](YM/优化清单与安装配置-1.2.1.md)** ← **先看这个**：本次改了什么、怎么从 GitHub 下载后配置、截图存在哪里
- [使用说明（网页版）](YM/使用说明.html)
- [可移植源码说明](YM/README.md)
- [网页桥接说明与排障](YM/web-deepseek-bridge/README.md)

## 下载后最短路径

1. 从 GitHub 下载 ZIP 或 `git clone` 本仓库；把 `YM/` 和 `inm/` 保持同级。
2. 安装 DSH 与官方 `dsh-pet@0.4.14`，退出 DSH；备份后，用 `YM/dsh-pet` 整体替换 profile 的 `node_modules/dsh-pet`。
3. 把 `YM/web-deepseek-bridge` 放到 `%USERPROFILE%\.dsh\web-deepseek-bridge`，双击 `start-bridge.vbs` 扫码登录 DeepSeek 网页端。
4. 按 [配置指南](YM/优化清单与安装配置-1.2.1.md) 把 `YM/config/main-config.jsonc` 放到 `%USERPROFILE%\.dsh\dsh-pet\main-config.jsonc`，并向 `cordis.patch.yml` 的 `llm-pi-ai.providers` 添加 `deepseek-web`。
5. 重启 DSH，右键大肥鱼 →「对话」发一句测试。要开机自启时双击 `install-autostart.vbs`。

**不要上传或分享运行后生成的 `web-deepseek-bridge/profile/`**：里面有你的 DeepSeek 网页登录态。聊天记忆、截图、凭据、日志和第三方 API Key 不在本仓库里。

## 目录

```text
YM/
├─ dsh-pet/                         已打补丁的 dsh-pet 0.4.14 完整插件
├─ web-deepseek-bridge/             DeepSeek 网页端本地桥接（源码、图标、启动/自启脚本）
├─ config/
│  ├─ main-config.jsonc             桌宠配置示例（网页模型、100 轮记忆）
│  └─ cordis.patch.web-bridge.sample.yml   DSH provider 配置示例
├─ patches/dsh-pet-0.4.14/          补丁、测试、已打补丁文件、web-no-fallback
├─ 优化清单与安装配置-1.2.1.md      优化清单 + 从 GitHub 下载后的配置方法
├─ 使用说明.html
└─ README.md

inm/                                图片素材（文档相对路径引用）
├─ assets/                          memes、pic、logo
├─ docs/                            说明图
└─ 图片清单.json
```

## 截图和隐私

自动看屏、发送时看屏、手动「识别桌面」的照片保存在 `%USERPROFILE%\.dsh\attachments`；
`dsh-pet\memory.json` 里保存的是附件引用，不是另一份图片。上传到网页端识图时桥接写一个临时文件，上传完立即删除；
网页对话随后删除，但 DeepSeek 服务端日志/备份按网页端隐私政策处理。后台每秒的快速预览只算本机灰度指纹，不保存不上传。
详见 [截图、附件和隐私](YM/优化清单与安装配置-1.2.1.md#四截图附件和隐私照片去哪了)。

原版项目：`PC2005-cloud/dsh-pet`（MIT）。素材版权归原作者与社区权利人。

# 大肥鱼 · DeepSeek 网页端桥接

这是大肥鱼 1.2.1 新增的本地网页模型桥。它把 DSH 的 OpenAI 兼容请求转成
`chat.deepseek.com` 网页端操作，让桌宠的对话、识图、碎碎念使用**网页账号的免费对话额度**，
而不是 `deepseek-account` 的 API token / 钱包。

> 非官方浏览器自动化：DeepSeek 网页改版、验证码、限流或登录失效都可能让桥接暂时失败。
> 网页端自己的免费额度不是无限的。桥接只会当成本机通道，请先看仓库的
> `优化清单与安装配置-1.2.1.md` 再配置。

## 文件

| 文件 | 作用 |
|---|---|
| `main.cjs` | Electron 主进程。运行本地 HTTP 服务、透明后台的 DeepSeek 网页窗口和托盘图标；处理文字、图片上传、请求排队。 |
| `package.json` | 让 Electron 以应用方式加载 `main.cjs`。 |
| `start-bridge.vbs` | 启动 `main.cjs`。自动寻找 `%DSH_PET_ELECTRON_PATH%`、`%DSH_HOME%\electron\electron.exe` 或 `%USERPROFILE%\.dsh\electron\electron.exe`。 |
| `install-autostart.vbs` | 在当前用户的启动文件夹创建「大肥鱼DeepSeek网页桥」快捷方式。 |
| `uninstall-autostart.vbs` | 删除这个启动快捷方式。 |
| `icon.ico` | 托盘图标。 |

运行时生成的内容（**不要发给别人或提交到公开仓库**）：

- `profile/`：独立 Electron profile，含 `chat.deepseek.com` 网页登录状态。**这是登录凭据，不是源码。**
- `bridge.log`、`bridge-status.json`：状态日志，不含用户消息正文。
- `tmp/`：上传图片的临时文件目录；每张图片上传完成后立即删掉该临时文件。
- `debug/`：失败时可能写出的诊断快照。

## 启动与登录

1. 确认已安装 DSH、dsh-pet 0.4.14 并能找到 `.dsh\electron\electron.exe`。
2. 双击 `start-bridge.vbs`。第一次没有登录态时，会打开一个独立的 DeepSeek 登录窗口。
3. 在这个窗口里自行用微信扫码或手机号验证码登录；程序不会读取、保存或输出密码、验证码。
4. 登录成功后窗口会自动转入透明后台并从任务栏隐藏，托盘出现「大肥鱼 · DeepSeek 网页桥接」图标。点最小化/关闭也会这样转入后台（不是退出）；单击或右键托盘图标可恢复窗口。
5. 状态检查（PowerShell）：

   ```powershell
   Invoke-RestMethod http://127.0.0.1:11436/health
   ```

   `loggedIn: true` 表示网页登录可用。窗口找不到时，点击托盘图标或右键菜单里的「显示 DeepSeek 网页窗口」。
6. 开机自启：双击 `install-autostart.vbs`。卸载自启：双击 `uninstall-autostart.vbs`。

## 配置（DSH 侧）

桥接服务默认监听 `http://127.0.0.1:11436/v1`，模型 id 是 `deepseek-web-chat`。
请按仓库的 `优化清单与安装配置-1.2.1.md`：

1. 在 DSH profile 的 `cordis.patch.yml` 中添加 `llm-pi-ai.providers.deepseek-web`（可直接参考 `../config/cordis.patch.web-bridge.sample.yml`）。
2. 在桌宠的 `main-config.jsonc` 中把 `chatModel`、`whisperModel` 指向 `deepseek-web / deepseek-web-chat`。
3. 如果还要保留余额显示，`balanceProvider` 仍可设 `deepseek-account`；它只查钱包，不调用语言模型。

配置字段要点：

- `api: openai-completions`
- `baseURL: http://127.0.0.1:11436/v1`
- `headers.Authorization: "Bearer deepseek-web-local"`：本机占位头，服务端不校验；**不要省略**，否则 pi-ai 会报 `No API key for provider: deepseek-web`。
- model `input: [text, image]`：图片输入必须声明 image，否则 DSH 会在发请求前就拒绝截图。
- 如果 11436 被占用：改 `main.cjs` 的 `PORT`，并同步修改上面的 `baseURL` 端口。

## 工作方式

1. 每个请求新建一个网页对话；有截图时通过 Chromium 调试协议把图片放进网页的文件上传控件，等待网页自己的上传完成。
2. 把 system、最近最多 `chatMemoryRounds` 轮历史（桌宠 1.2.1 为 100 轮）和当前文字拼成给网页模型的用户消息，填入输入框并发送。
3. 网页端自己处理 PoW、上传、流式回答；桥接优先从 `.ds-markdown` 读最后一条正文，同时用 Chromium 调试协议监听 `/api/v0/chat/completion` 的 SSE 网络响应，解析 `update_session` 事件里的 `RESPONSE` 内容。窗口不可见、DOM 为空时用 SSE 正文兜底，转成 OpenAI 兼容的流式/非流式响应。
4. 回复后调用网页自己的删除接口删掉这个桥接会话，避免把网页历史堆满。每次使用同一个网页账号，聊天内容仍会瞬间发送到 `chat.deepseek.com`；删除不保证服务端立即物理清除，详细隐私以 DeepSeek 网页端政策为准。

## 已知限制

- 同一时间只处理一条模型请求；同时到来的请求会排队（最多 4 个、最多等 15 秒），队列满或等太久才返回 HTTP 429。
- 最小化/关闭窗口不会退出；它只会把窗口变成屏幕上的透明后台（从任务栏隐藏），托盘图标还在。要真正退出请用托盘的「退出网页桥接」。
- 图片最多 4 张/次、单张不超过 24 MB。实际限制以网页上传控件和网页账号规则为准。
- DeepSeek 网页端改版可能导致 DOM 选择器、上传控件或接口路径失效，需要修 `main.cjs`。
- 网页端“智能搜索”的状态沿用网页账号自己的设置；桥接不会额外强制搜索。
- 桥接失败时，dsh-pet 的防回退补丁会直接报错，**不会自动改用按 token 计费的模型**。

## 快速排障

| 现象 | 检查 |
|---|---|
| `connect ECONNREFUSED 127.0.0.1:11436` | 桥接没启动：运行 `start-bridge.vbs`，看托盘图标。 |
| `DeepSeek 网页端尚未登录` | 托盘打开窗口，重新扫码/验证码登录。 |
| `No API key for provider: deepseek-web` | `cordis.patch.yml` 少了 `headers.Authorization` 或模型 provider 没重载。 |
| `no adapter registered for provider "deepseek-web"` | `llm-pi-ai` 配置未加载或格式不对；修改后重启 DSH/重载该插件。 |
| 最小化/后台后原来回复为空 | 1.2.1 已修复：桥接现在从 SSE 网络响应取正文；窗口最小化会转透明后台。 |
| 启动时 Windows Script Host 报 `800A0408` | 旧 VBS 用了 UTF-8 中文提示；1.2.1 的 `start-bridge.vbs`/自启脚本改纯 ASCII。重新取本包或把提示改成英文/ANSI 编码。 |
| 图片无回答/上传失败 | 看 `bridge.log`；确认模型声明了 `image`，并且网页上传控件没被改版破坏。 |
| 桥接进程重复启动 | 正常：`requestSingleInstanceLock` 会让重复进程静默退出。 |

状态/退出用的本机接口：`GET /health`、`POST /admin/quit`。它们只监听 `127.0.0.1`，不暴露到局域网。

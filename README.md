# 大肥鱼 AI 陪伴桌宠 · 可移植源码包

这是「大肥鱼」桌宠的可移植源码副本，和当前正在运行的桌宠本体互不影响。  
图片素材单独放在同级的 `inm/`，源码与说明放在 `YM/`，文档中的图片全部使用相对路径引用。

![大肥鱼官方三视图](inm/docs/official-tri-view.png)

## 从这里开始

- [使用说明](YM/使用说明.html)（图片引用 `../inm/docs/...`）
- [可移植源码说明](YM/README.md)

## 目录

```text
YM/                         ← 源码与说明
├─ dsh-pet/                 ← 已打补丁的 dsh-pet 0.4.14 完整插件包（可运行代码 + 源码）
├─ patches/                 ← 补丁 diff、已打补丁文件、测试脚本
├─ config/main-config.jsonc ← 大肥鱼配置示例
├─ 使用说明.html
└─ README.md

inm/                        ← 单独整理的图片素材
├─ assets/                  ← memes、pic、logo 等
├─ docs/                    ← 说明页图片
└─ 图片清单.json
```

## 说明

- 需要 **DeepSeek Harness (DSH)** 运行环境；这不是独立 exe，而是 `dsh-pet` 插件工程副本。
- 把 `YM` 和 `inm` 一起复制到另一台 Windows 电脑的同一父目录，保持同级关系。
- 安装原版 `dsh-pet@0.4.14` 后，可用本目录的 `YM/dsh-pet` 替换目标 profile 的插件目录。
- 详细的步骤、配置调整与相对路径说明见 [YM/README.md](YM/README.md)。

原版项目：PC2005-cloud/dsh-pet（MIT）。

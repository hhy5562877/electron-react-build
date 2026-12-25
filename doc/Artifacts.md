# 安装包产物清单

ERB 在成功生成安装文件后，把本次构建返回的产物写入输出目录下的 `erb-manifest.json`。构建预检和仅生成解包目录的 `dir` 模式跳过清单。每个版本、架构或平台请使用独立的输出目录。复用同一目录时，新的清单会原子替换旧清单，历史文件不会自动加入。

## 用于 CI 的校验

在已安装 ERB 的 Electron 应用目录内运行下列命令。

```powershell
erb build --win
erb verify --manifest release/win/erb-manifest.json --json
```

收到构建产物后，请保留清单和所有文件的相对目录结构，再次执行校验。缺少文件、内容改变或清单不符合格式时，命令以非零状态退出。校验只读取清单列出的文件，目录中其他文件不会影响结果。

## 文件格式

清单包含 `schemaVersion`（当前为 1）、`app`（名称、版本和应用 ID）、`target`、`arch`、`formats` 和 `artifacts`。每条产物记录含 `path`（相对于清单目录，分隔符为 `/`）、`role`、`size`（字节）和 `sha256`（64 位小写十六进制摘要）。

| 角色        | 文件                                  |
| ----------- | ------------------------------------- |
| `setup`     | Windows 品牌安装器 `*-Setup.exe`      |
| `nsis`      | Windows 原生内包 `*-nsis.exe`         |
| `installer` | DMG、AppImage 或 DEB                  |
| `archive`   | ZIP                                   |
| `blockmap`  | 增量更新块映射                        |
| `update`    | 更新通道的 YML 文件（若本次构建生成） |

仅接受清单目录内的普通文件。绝对路径、父目录引用、符号链接、硬链接和重复条目都会导致校验失败。清单最大 256 KiB，最多 128 条产物。Windows 的 `nsis` 目标须同时包含品牌安装器和原生内包。

请从可信来源获取清单。SHA-256 用于检查文件与清单的一致性，无法独立证明发布者身份。正式分发时请配置代码签名，保留 electron-updater 所需的原生更新元数据。生成和校验清单均不会上传文件。

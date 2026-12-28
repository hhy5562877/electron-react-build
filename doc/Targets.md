# 构建目标与应用资源

每次构建选择一个平台、一种处理器架构，可以同时生成多个分发格式。实际打包在目标系统执行。跨平台预检使用 `--dry-run`，它检查安装工程、应用入口、目标和输出路径，跳过编译、签名与写入。

| 平台 | 架构 | 默认格式 | 可选格式 |
| --- | --- | --- | --- |
| `--win` | x64 | nsis | zip、dir |
| `--mac` | x64、arm64，默认跟随 Node.js 进程架构 | dmg、zip | dir |
| `--linux` | x64、arm64，默认跟随 Node.js 进程架构 | AppImage | deb、zip、dir |

在仓库根目录验证示例时运行以下命令。指定 `--format` 会替换默认格式，多个名称使用英文逗号连接。也可以在已安装 CLI 的业务项目中通过 `erb` 执行。

```powershell
pnpm erb --project examples/video/erb.json --linux --arm64 --format "AppImage,deb" --dry-run
pnpm erb --project examples/video/erb.json --mac --arm64 --format "dmg,zip" --dry-run
pnpm erb --project examples/video/erb.json --win --dir -o release/debug
pnpm erb --project examples/office/erb.json --win --x64 --format "nsis,zip" -o release/windows-x64
```

## 选择分发方式

- `--dir` 单独使用，生成可直接测试的应用目录。实际构建结果的 `appOutDir` 指向该目录。分发前应保留运行库、语言资源和许可文件。
- Windows 的 `nsis` 会生成原生内包、品牌 `*-Setup.exe` 和相关更新文件。品牌安装页、可选组件安装与卸载由这条安装路径提供。Windows 的 `zip` 和 `dir` 直接包含应用，不运行安装向导。
- macOS 与 Linux 的应用可以在首次启动时使用一并打包的 SDK 展示引导页。使用 `deb` 时还要根据业务项目填写维护者和主页等包元数据。切换架构前应确认原生依赖支持目标架构。
- ERB 使用本地构建模式，保留业务项目的签名与更新配置，发布上传由业务流程负责。

## 输出位置

未指定时使用应用根目录下的 `release/win`、`release/mac` 或 `release/linux`。传入 `--output` 后直接使用该相对目录，不再附加平台名。建议按平台、架构区分目录，避免同名文件覆盖。重复构建时仅使用本次返回的产物列表。

输出目录必须位于应用内，不允许绝对路径、越级路径、链接、隐藏目录、设备名、常见源码或依赖目录，也不能包含应用入口。请使用专用目录，electron-builder 会重建其中的解包目录。

## 保留业务配置

业务应用的 `package.json` 可继续配置 `build.files`、`build.extraResources` 与 `build.afterPack`。ERB 将 SDK 放入 `resources/erb` 并单独监听打包完成事件，业务配置应保留这一资源路径给 SDK。请只构建可信应用，因为构建钩子会在本机执行。

应用根目录的默认文件匹配会排除 `release/`、`.erb-build/` 和 `.erb-cache/`，Windows 配置可选组件时还会排除 `optional/`。如果将产物放在其他目录，建议在业务配置中明确指定 `build.files`，以免下次打包时带入旧产物。自定义 `from` 来源也应自行排除不需要的文件。

有关签名、更新、首次引导与组件配置，请参阅[应用接入与构建](Build.md)和[Windows 安装宿主](../native/README.md)。

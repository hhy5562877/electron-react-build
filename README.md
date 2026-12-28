# ERB · Electron 应用打包工具与 React 安装包设计器

ERB 将 `erb` 命令、Node.js API 和 Studio 设计器打成一个开发依赖。应用打包由 electron-builder 执行，ERB 负责工程校验、离线 React 页面、Windows 原生宿主和产物清单。你可以在画布上编辑欢迎页、协议、安装选项和进度页，用流程图连接安装、重试和完成动作，再把同一套页面与流程用于不同产品。

Windows 将 React 页面和 NSIS 安装包一起封装到离线 `Setup.exe`。macOS 和 Linux 使用各自的分发格式，通过 SDK 在应用首次启动时展示引导页。

![ERB Studio 设计画布，左侧管理页面和图层，右侧编辑安装按钮属性](doc/images/workspace.png)

## ERB 2.0 候选版

首次制作可以选择「快速配置」，读取应用信息，选择模板、品牌和安装选项，再进入交互预览。设计、流程与快速配置共用当前工程。点击「构建」选择可信应用目录，预检通过后确认构建。在结果中核对文件角色和清单，再启动品牌安装包。

![快速配置和英文安装界面](doc/images/quick.png)

独立设计器与 CLI 使用相同版本。参阅[工具准备](doc/Tools.md)、[CLI 诊断与迁移](doc/CLI.md)、[独立分发和回退](doc/Distribution.md)和[验收记录](doc/step/ERB/2.0.md)。此版本尚未正式发布。

默认模板为「云境」。[模板库](doc/templates.md)保留 5 套经典模板，新增 14 套原创场景。Studio 可搜索和预览模板，复用整个设计或只替换样式。仅换样式会保留原坐标、文案、操作和安装策略，跨布局复用时请复核文字和背景。

![19 套安装器模板实拍](doc/images/templates.png)

[安装策略和 NSIS](doc/NSIS.md)支持当前用户和全机安装、升级失败回滚、中断恢复、卸载确认和完整主脚本导出。[在线分发](doc/Online.md)提供固定版本与最新版引导程序，下载的完整安装器与离线产物共用同一安装逻辑。

## 在业务项目中使用 CLI

使用 Node.js 24。在已安装依赖的 ERB 源码根目录运行 `pnpm package:cli`，得到 `release/cli/electron-react-builder-2.0.0-rc.1.tgz`。已有该文件可直接从这一步开始，在自己的 Electron 应用根目录执行以下命令，将归档路径换成本机的位置。

```powershell
pnpm add -D "D:\Code\electron-react-builder\release\cli\electron-react-builder-2.0.0-rc.1.tgz"
pnpm exec erb init --template skyline
pnpm exec erb studio
```

也可用 `npm install -D <本地归档路径>` 安装，再用 `npx --no-install erb` 调用。应用需在 `package.json` 声明 Electron，设置稳定的 `build.appId` 和有效的 `name`、`version`、`main`。初始化读取品牌和版本，不覆盖现有工程。Studio 保存完整工程时，建议另存为 `design.erb`，后续通过 `-c design.erb` 指定，或在 `package.json` 设置 `"erb": { "project": "./design.erb" }`。

先按业务项目的方式编译主进程和前端，确保 `main` 文件存在。以下命令在 Windows x64 上执行，生成品牌安装器需要下文所列 C++ 工具链。

```powershell
pnpm exec erb validate
pnpm exec erb preview
pnpm exec erb --win --dry-run --json
pnpm exec erb --win --format "nsis,zip"
pnpm exec erb verify --manifest release/win/erb-manifest.json
```

省略命令即执行 `build`，默认读取应用的 `erb.project` 或根目录的 `erb.json`。直接运行 `pnpm exec erb` 使用应用的构建设置或当前平台默认值。只生成可运行目录可用 `pnpm exec erb --dir`。在应用的 `package.json` 中也可以添加脚本。

```json
{
  "scripts": {
    "installer:edit": "erb studio",
    "installer:check": "erb build --dry-run --json",
    "dist:win": "erb --win --x64 --format nsis,zip --publish never"
  }
}
```

完整选项见 `pnpm exec erb --help`、[工程配置](doc/Config.md)、[平台与格式](doc/Targets.md)、[产物校验](doc/Artifacts.md)及 [Node API](doc/API.md)。只对可信应用执行构建，业务工程的打包钩子会在本机运行。

## 模板和安装策略

```powershell
pnpm exec erb doctor
pnpm exec erb templates list
pnpm exec erb templates preview skyline
pnpm exec erb nsis inspect
pnpm exec erb nsis validate
pnpm exec erb nsis export -o installer
```

`templates preview` 在当前目录生成 `.erb-build/preview.html`。`nsis validate` 检查策略、脚本路径与必要标识，实际编译由 Windows 构建执行。导出后在 v2 工程设置 `"installation": {"mode":"custom","script":"installer/installer.nsi"}` 接管脚本。自管模式仅使用已审查的业务源码。普通工程可保留托管模式，在 Studio 调整策略。

## 从源码启动

准备支持 SHA-256 仓库的 Git、Node.js 24 和 pnpm 12。仓库的构建工作流使用 pnpm 12.4.2。首次安装需要下载依赖和 Electron 运行时。在终端执行以下命令，后续操作都在仓库根目录完成。

```powershell
git clone https://github.com/hhy5562877/electron-react-build.git
Set-Location electron-react-build
pnpm install --frozen-lockfile
pnpm build
pnpm erb studio --project examples/video/erb.json
```

打开「光帧视频」工程后，在左侧选择「欢迎页面」，选中「立即安装」按钮，在右侧调整样式。切到「流程」查看按钮对应的安装路径。点击「预览」可以模拟磁盘不足、安装失败和重试，预览不会执行安装。

需要默认工程时运行 `pnpm start`。只在浏览器编辑和预览可运行 `pnpm dev`。Windows 免安装设计器需要先运行 `pnpm package:studio`，再双击生成的 `release/studio/Start Studio.cmd`。详见[桌面版使用说明](doc/Desktop.md)。

## 用示例生成安装包

[云境示例](examples/skyline/erb.json)使用托管脚本。以下命令在 Windows x64 构建机上生成离线安装器、两个本机测试引导包和签名渠道清单。在线演示需要在示例配置指定的回环地址提供产物，测试包仅用于本地验证。正式发布需改用 HTTPS、Windows 签名证书和受控的渠道私钥。

```powershell
pnpm erb build --app-dir examples/skyline --win --all-installers
pnpm erb verify --manifest examples/skyline/release/win/erb-manifest.json
```

另两个示例共用 `modern` 模板。视频示例固定应用版本，办公示例从 `package.json` 读取版本，并配置了独立协议和可选数据组件。

| [光帧视频工程](examples/video/erb.json) | [云简办公工程](examples/office/erb.json) |
| --- | --- |
| ![光帧视频 Windows 安装器](doc/images/video-setup.png) | ![云简办公 Windows 安装器](doc/images/office-setup.png) |

在任意开发平台都可以校验工程、生成离线预览和检查构建配置。预览文件位于 `examples/video/.erb-build/preview.html`。参数 `--dry-run` 会检查项目和应用入口，跳过原生编译、签名与打包。

```powershell
pnpm erb validate --project examples/video/erb.json
pnpm erb preview --project examples/video/erb.json
pnpm erb build --project examples/office/erb.json --win --dry-run
```

实际打包请在目标系统上运行。Windows x64 构建机需要 Visual Studio C++ x64 Build Tools、Windows 10 或 11 SDK、系统的 `curl.exe` 和 `tar.exe`。首次构建会下载并校验 WebView2 SDK。要查看 React 安装页，运行安装器的电脑还需要 WebView2 Runtime。

```powershell
pnpm erb build --project examples/video/erb.json --win
pnpm erb build --project examples/office/erb.json --win
```

**查看品牌安装页，请双击示例目录下 `release/win/*-Setup.exe`。** 例如 `examples/video/release/win/erb-video-demo-1.0.0-Setup.exe`。同目录的 `*-nsis.exe` 是原生安装内包，`win-unpacked/` 存放应用本体。缺少 WebView2 时会回退到原生向导。

| 构建系统 | 目标参数 | 应用目录下的产物 | 界面展示时机 |
| --- | --- | --- | --- |
| Windows x64 | `--win` | `release/win/` 下的 Setup、NSIS 和 blockmap | 安装前，当前用户或全机安装 |
| macOS | `--mac` | `release/mac/` 下的 DMG、ZIP，架构跟随构建机 | 接入 SDK 后首次启动 |
| Linux x64、arm64 | `--linux` | `release/linux/` 下的 AppImage，默认跟随 Node.js 架构，可选 DEB、ZIP | 接入 SDK 后首次启动 |

## 接入已有 Electron 应用

1. 参考[视频示例](examples/video/erb.json)，在应用根目录放置精简版 `erb.json`。为每个产品设置独立的 `appId`、名称和品牌色。版本要和应用的 `package.json` 一致。
2. 先编译业务应用，确认 `package.json` 中声明的 `main` 入口已生成。从 ERB 仓库打开工程，在「品牌与应用」里调整文案和协议。
3. 在桌面版点击「构建」，选择当前系统和可信的业务目录。也可以用 CLI 将设计文件与业务源码分开存放。下例中的两个路径需换成本机实际位置。

```powershell
pnpm erb build --project "D:\Design\my-app.erb" --app-dir "D:\Apps\my-app" --win
```

macOS 和 Linux 应用还需在创建主窗口前调用 `showOnboarding()`。参阅[构建手册](doc/Build.md)中的主进程示例、素材路径、可选数据组件和更新配置。

## 编辑与复用

多个产品可以用精简配置的 [`extends` 继承品牌模板](doc/Config.md#继承品牌模板)，锁定公共设计版本，在子模板覆盖品牌色、图片、布局和主题变量。用 `erb inspect --json` 检查合并结果。Studio 打开时读取最新设计，另存完整工程时保留当前快照。

- Ctrl+Z 撤销，Ctrl+Y 重做，Ctrl+C/V 复制粘贴，Ctrl+D 复制一份，Ctrl+G 组合或取消组合。方向键微调，Shift 加方向键移动 10 像素。
- 桌面端 Ctrl+S 保存完整工程，Ctrl+Shift+S 另存。精简配置首次保存需另存为完整 .erb。每个工程的本地草稿独立存储，切换工程会清空撤销历史。手动保存后仍需确认 CLI 的工程引用。
- 选中多个图层后点击「保存为组件组」。组件库可再次插入、用当前选择升级版本或删除。已插入的实例保留插入时的快照。
- 应用名称旁的下拉菜单可「复用工程」。从另一份工程复制页面、合并组件库、替换流程或导入模板。组件库按名字匹配，高版本覆盖低版本，工程变量冲突时保留当前值。替换模板会重建页面和流程，操作可撤销。
- 在业务仓库维护精简版 erb.json 可将品牌配置与公共模板分开。完整工程是独立快照。v1 默认沿用原脚本，v2 默认启用托管脚本。已有 v1 安装目录没有托管归属标记，发布升级前需规划迁移，或继续使用 legacy。

## 开发与验证

| 命令 | 用途 |
| --- | --- |
| pnpm dev | 本地浏览器编辑和预览，真实构建使用桌面入口 |
| pnpm check | 类型检查、单测、前端及桌面进程构建 |
| pnpm test:ui | 构建后运行 Edge 交互、独立 HTML 与 Electron IPC 测试 |
| pnpm test:templates | 校验全部模板页面与画布渲染 |
| pnpm test:nsis | 在隔离示例上实测托管安装、升级、故障注入、回滚与卸载 |
| pnpm test:native | 在 Windows 交互桌面检查实包欢迎页、最小化恢复，再安装、升级和卸载隔离演示应用 |
| pnpm package:studio | 生成 Windows 免安装设计器和工作区启动入口 |
| pnpm package:studio:dist | 生成当前平台独立 Studio 及校验清单 |
| pnpm package:cli | 构建命令行、API、离线页面和 Studio，打成可安装的 .tgz |
| pnpm test:cli | 在临时应用安装刚生成的 .tgz，验证命令与 Node API，Windows 上另测设计器构建与真实安装包 |
| pnpm erb --help | 查看 CLI 选项 |

提交前运行 `pnpm check`。界面测试和 Windows 原生测试需要单独运行。Windows 界面测试使用 Edge，其他平台需准备 Playwright Chromium。原生测试还需要 WebView2 Runtime 和上述 Windows 构建工具。

## 文档与发布

[跨平台构建与 SDK](doc/Build.md) · [桌面版](doc/Desktop.md) · [流程编排](doc/Workflow.md) · [接口](doc/API.md) · [组件与模板扩展](doc/Extensions.md) · [Windows 原生宿主](native/README.md) · [变更日志](CHANGELOG)

本地示例和设计器默认未签名。生产分发前请替换示例标识、品牌素材与协议，在受控构建环境配置证书和更新源。Windows 自动更新使用 NSIS 内包和匹配的更新文件。静默安装或回退到原生向导时会跳过 WebView2，强制性条件应在原生安装阶段执行。

项目采用 [MIT 许可证](LICENSE)。分发时还需遵守所用运行时、第三方依赖和素材各自的许可条款。

# 应用接入与构建

在业务应用中可[将 ERB 安装为开发依赖](../README.md#在业务项目中使用-cli)，执行 `pnpm exec erb`。源码仓库使用 Node.js 24、pnpm 12 和 `pnpm erb`。示例固定使用 Electron 45.6.1，业务项目可以使用自己的 Electron 版本。构建目录应来自可信来源，electron-builder 会读取其中的配置和构建钩子。发布之前需要替换示例标识、产品协议和品牌资源。

## 运行示例

从仓库根目录执行。两个独立应用分别展示基础安装和 Windows 可选数据组件，共用 modern 1.0.0。

```powershell
pnpm install --frozen-lockfile
pnpm build
pnpm erb studio --project examples/office/erb.json
pnpm erb validate --project examples/video/erb.json
pnpm erb preview --project examples/video/erb.json
pnpm erb build --project examples/video/erb.json --win
pnpm erb build --project examples/office/erb.json --win
```

- `init --template modern --project my-app/erb.json` 在有版本号的应用中初始化跟随版本的精简配置，指定 `.erb` 可写出完整快照。两种方式都拒绝覆盖。默认使用 skyline。运行 `erb templates list` 获取完整模板目录。
- `preview` 在工程旁生成 `.erb-build/preview.html`。用浏览器打开本地文件即可演练流程，不会安装应用。
- `build` 默认使用工程所在目录为 Electron 项目根。若设计工程单独存放，使用 `--app-dir` 指向已完成前端和主进程编译的应用项目。支持 `--win`、`--mac`、`--linux` 三选一。
- `build --dry-run` 在任意系统校验模板、组件、流程、包名、版本、应用入口和目标平台。它跳过原生工具链、签名验证和实际打包。构建结果最后一行为含 outputDir 和 artifacts 的 JSON。
- 业务脚本可通过 [Node API](API.md) 直接构建。平台、架构、格式和 `--dir` 规则见[构建目标](Targets.md)。构建文件包后运行 `pnpm erb verify --manifest examples/video/release/win/erb-manifest.json` [核对产物](Artifacts.md)。

## 多产品复用

可直接在每个应用根目录维护精简的 `erb.json`。示例中的 logo、背景、协议文件为可选字段，使用时请先放置实际素材。

```json
{
  "schemaVersion": 1,
  "template": "modern",
  "templateVersion": "1.0.0",
  "app": {
    "name": "云简办公",
    "appId": "com.example.erb.office",
    "versionSource": "package.json"
  },
  "brand": {
    "primaryColor": "#3155C7",
    "logo": "./assets/logo.png",
    "background": "./assets/window.jpg"
  },
  "features": {
    "customDirectory": true,
    "desktopShortcut": true,
    "license": "./license.txt"
  },
  "variables": {"tagline": "从一份会议纪要开始协作"},
  "targets": ["windows", "macos", "linux"]
}
```

`versionSource` 从配置同级的 package.json 读取版本，也可改用 `version` 固定版本，两者互斥。版本必须与目标应用一致。模板版本不匹配时停止展开。工程内的 PNG、JPEG 和 WebP 图片会转为内联数据，单个文件上限约 6 MB。协议支持 UTF-8 的 .txt、.md 或正文。以 `./` 开始的引用必须位于工程目录。桌面工具保存时写出包含页面、流程和素材的完整 JSON 快照，可另存为 `.erb` 以保留精简配置。

业务目录需含 package.json，声明合法的 name、version、相对路径 main 及 electron 依赖。Windows 可执行名沿用 name。各产品分别固定 name、appId 和自定义 nsis.guid，升级前核对旧包身份。示例的 npmRebuild 和 node_modules 排除项仅适合无外部依赖的示例。实际业务请配置 build.files 仅收录运行所需资源，并保留业务依赖。

Windows 可选数据文件在业务 package.json 的 `erb.components` 中声明。参考 [办公示例](../examples/office/package.json) 与 [宿主说明](../native/README.md)。v2 可通过 [NSIS 主脚本](NSIS.md)接管。托管与自管模式通过导出的脚本集成业务逻辑。旧模式启用可选数据时不能同时传入自定义 include。

## 首次启动引导

构建器把 SDK、preload 和引导资源写入应用的 resources/erb。应用主进程在 `app.whenReady()` 之后、创建业务窗口之前调用 SDK。请在引导前监听所有窗口关闭事件，启动期间保持进程存活。否则唯一的引导窗口关闭时，Electron 会默认退出。

```js
const { app, dialog } = require('electron')
const { join } = require('node:path')
let starting = true
app.on('window-all-closed', () => {
  if (!starting) app.quit()
})

app.whenReady().then(async () => {
  if (app.isPackaged) {
    const sdk = require(join(process.resourcesPath, 'erb', 'sdk.cjs'))
    await sdk.showOnboarding()
  }
  await createMainWindow()
  starting = false
}).catch(() => {
  dialog.showErrorBox('启动失败', '请检查安装完整性。')
  app.quit()
})
```

返回值为 skipped、dismissed 或 completed。开发环境、Windows 和已完成引导的用户直接跳过。macOS 和 Linux 通过沙箱窗口展示欢迎页，确认后在 userData 按 appId 保存完成标记。关闭未确认的引导后再次启动会重新展示。示例允许关闭后继续进入应用，业务可自行处理 dismissed。该引导不能代替安装前的强制许可检查。

## 发布和 CI

| 构建节点 | 目录 | 产物 |
| --- | --- | --- |
| Windows x64 | release/win | 品牌 Setup.exe、NSIS 内包及 blockmap |
| macOS Intel 或 Apple 芯片 | release/mac | 当前架构的 DMG 和 ZIP，背景使用 PNG 或 JPEG |
| Linux x64 或 ARM64 | release/linux | 当前架构的 AppImage，使用 `--format AppImage,deb` 同时构建 DEB |

Windows 需要 Visual Studio C++ x64 Build Tools 和 Windows SDK，首次构建需准备 WebView2 SDK。双击品牌安装器只依赖包内文件，缺 WebView2 Runtime 时显示原生向导。内包和外壳均走 electron-builder 签名配置。未配置证书可生成未签名调试包。正式发布建议启用 forceCodeSigning，签名失败时不交付新外壳。macOS 正式分发应另配签名与公证。所有凭据通过构建环境注入。

构建命令固定 `publish: never`。自动更新由业务项目的 electron-updater 和已有发布源负责。按应用独立配置 build.publish，核对更新清单、版本及哈希后再发布。Windows 更新源使用 NSIS 内包及其 blockmap，macOS 保留 ZIP。示例未配置更新服务器。

[候选工作流](../.github/workflows/installers.yml) 在五种构建节点复用一份 CLI 归档，独立接入后构建示例和 Studio。日常验证不发布，正式签名和发布需单独授权。详见[发行与验收](Distribution.md)。

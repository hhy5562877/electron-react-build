# ERB Studio 桌面设计器

## 从业务项目启动

在已安装 Electron 及 ERB 的可信业务目录下运行 `pnpm exec erb studio`。命令优先使用应用目录中的 Electron，从 `package.json` 的 `erb.project` 或 `erb.json` 展开工程。无默认工程时可从设计器开始新建。指定 `-c design.erb` 可打开独立文件，必要时用 `--app-dir` 指定应用目录。

完整 .erb 工程使用 Ctrl+S 原位保存，Ctrl+Shift+S 另存为。内联配置、精简配置和引用外部资源的工程，首次写入需选择独立文件。磁盘内容已变化时拒绝原位覆盖。要让下次 CLI 构建使用另存后的设计，请同步[工程引用](Config.md)。点击「构建」并确认业务目录后，Studio 在该目录执行 CLI。请确保 Node.js 24 在 PATH 内。

每次编辑后使用 IndexedDB 保存独立草稿，切换工程清空撤销和重做历史。重新打开原文件时可以选择恢复草稿。若发现磁盘版本变化，恢复的内容需要另存。浏览器版导出使用下载，不会覆盖本地源文件。

快速配置中读取不同应用标识的业务工程，或连续读取不同应用目录，会保留当前设计并新建独立草稿。第一次保存需要另存工程。重新读取同一应用时可以更新版本和图标，切换至专业编辑再返回仍可配置本次读取的可选组件。业务应用目录仅用于本机会话和草稿定位，不写入分发工程。

## Windows 免安装设计器

在工作区内双击 `release/studio/Start Studio.cmd` 打开 ERB Studio，可以用当前工作区的工具链构建业务安装包。该启动器只为本次运行设置 `ERB_WORKSPACE`，不会更改系统环境变量。

需要分发设计器时，复制整个 `release/studio/win-unpacked` 文件夹，双击其中的 `ERB Studio.exe`。保留相邻的运行库、语言资源和许可证。单独的分发目录支持本地编辑、保存、打开、流程校验和交互预览。该产物未进行代码签名。

构建时优先使用受信任业务目录中同版本的 CLI。独立版还可在「构建」里[准备构建工具](Tools.md)或指定同版本的受信任 `ERB_WORKSPACE`。仅设计与预览不需要这些工具。实际构建依赖项目和系统工具链，见[构建说明](Build.md)。构建钩子会执行本地代码，务必先确认业务目录和工具来源。

## 重新生成

在 Windows 开发机上安装锁定的工作区依赖，并确认 Electron 运行时已下载。关闭旧版设计器后在仓库根目录依次运行以下命令。打包会重建 `release/studio/win-unpacked`，请将设计工程另存到该目录以外。

```powershell
pnpm build
node scripts/package-studio.mjs
node apps/desktop/smoke.mjs --portable
```

脚本复制本机 Electron 运行时及编译后的界面、主进程和 preload。分发目录不包含开发工作区、构建工具链或业务项目。有关 macOS、Linux 及 Windows 归档交付，请查阅[分发说明](Distribution.md)。

# ERB Studio

基于 React 的 Electron 安装包设计器。一个团队可以在多个应用间复用页面、控件、流程和品牌模板。工程以 JSON 形式保存在本地，可加入 Git。

## 快速使用

在 Windows 工作区内双击 `release/studio/Start Studio.cmd`。从源码首次启动需要 Node.js 24 和 pnpm 12。

```powershell
pnpm install --frozen-lockfile
pnpm build
pnpm erb studio --project examples/video/erb.json
```

使用左侧面板切换页面、拖入控件或更换模板。在画布拖动、框选、旋转或缩放，按住 Shift 多选。右侧编辑样式及交互。点击顶部「预览」模拟安装和异常。预览时不会实际启动 NSIS。

点击「品牌与应用」修改应用标识、产品名、协议、品牌色和文案。应用版本必须与业务目录 package.json 一致。点击「构建」选择当前系统和可信应用目录。Windows 用户下载 Setup.exe，自动更新使用同目录下的 nsis.exe 以及匹配的更新文件。

- Ctrl+Z 撤销，Ctrl+Y 重做，Ctrl+C/V 复制粘贴，Ctrl+D 复制一份，Ctrl+G 组合或取消组合。方向键微调，Shift 加方向键移动 10 像素。
- 点击「保存工程」写出可携带素材的完整 .erb。大工程请手动保存，本地草稿受浏览器存储配额限制。
- 选中多个图层后点击「保存为组件组」。组件库可再次插入、用当前选择升级版本或删除。已插入的实例保留插入时的快照。
- 应用名称旁的下拉菜单可「复用工程」。从另一份工程复制页面、合并组件库、替换流程或导入模板。组件库按名字匹配，高版本覆盖低版本，工程变量冲突时保留当前值。替换模板会重建页面和流程，操作可撤销。
- 在业务仓库维护精简版 erb.json 可将品牌配置与公共模板分开。完整工程是独立快照。只接受 schemaVersion 1，发现更高版本会提示错误。内置 modern、minimal、creative、enterprise、professional 五套预设。
- Windows 使用轻量宿主、系统 WebView2 和标准 NSIS。macOS 和 Linux 使用原生分发方式，业务端接入首次启动 SDK。Windows 支持 x64 当前用户安装，Linux 目标为 x64，macOS 由当前构建节点架构决定。

## 开发与验证

| 命令 | 用途 |
| --- | --- |
| pnpm dev | 本地浏览器编辑和预览，真实构建使用桌面入口 |
| pnpm check | 类型检查、单测、前端及桌面进程构建 |
| pnpm test:ui | 构建后运行 Edge 交互、独立 HTML 与 Electron IPC 测试 |
| pnpm test:native | Windows 编译宿主并实际安装、升级和卸载隔离演示应用 |
| pnpm package:studio | 生成 Windows 免安装设计器和工作区启动入口 |
| pnpm erb --help | 查看 CLI 选项 |

## 文档

[跨平台构建与 SDK](doc/Build.md) · [桌面版](doc/Desktop.md) · [流程编排](doc/Workflow.md) · [接口与插件](doc/API.md) · [Windows 原生宿主](native/README.md)

本地示例和设计器没有代码签名。生产分发前使用受控构建环境配置证书、更新源和正式协议。Windows 缺少 WebView2 或静默安装时走原生安装器，强制性条件应在原生安装阶段执行。预览和 WebView2 流程中的自定义判断不能代替系统级检查。

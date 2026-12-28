# ERB 2.0 候选版接口

## 独立 Node API

构建、检查和诊断共用架构选择规则。命令行参数或 Node API 的 `arch` 优先，其次读取同目标的工程配置，最后在 macOS 与 Linux 目标按 Node.js 进程选取 arm64 或 x64。Windows 只支持 x64。此前在 Linux ARM64 节点生成 x64 包的工程应显式传入 `--x64`。

2.0 候选版扩展了 Node API。新增 `doctor(options?)`、`inspect(options?)`、`analyze(options?)`、`previewMigration(options?)` 和 `prepareTools({from?})`。参数、诊断结果与离线 SDK 约束见 [CLI 契约](CLI.md)。这些接口仅在本地执行，无 HTTP 路由。预检读取应用元数据，实际构建只应在受信任的工程中运行。

`inspect(options?)` 和 `erb inspect --json` 的结果新增 `primaryColor`（如 `"#265ACE"`）和 `theme`（如 `{"spacing":8,"shadow":false}`，未指定时为 `{}`）。颜色和主题已经合并[品牌模板](Config.md#继承品牌模板)及产品覆盖值。原有字段保留。精简工程可选 `extends: {file, version}`，每层要求精确版本匹配。模板缺失、越界、循环或版本冲突时 Node Promise 拒绝，CLI 返回非零退出码。完整工程沿用独立快照格式。

Node.js 24 支持 ESM 和 CommonJS，根包随附 TypeScript 声明。以下示例从业务项目运行，使用与命令行相同的[配置发现规则](Config.md)和[平台格式](Targets.md)。

```js
import { build, verifyManifest } from 'electron-react-builder'

try {
  const result = await build({ appDir: '.', target: 'win', formats: ['nsis', 'zip'], onProgress: console.error })
  if (result.manifest) console.log(await verifyManifest(result.manifest))
} catch {
  console.error('安装包构建或校验失败')
  process.exitCode = 1
}
```

| 函数 | 参数 | 成功返回值 |
| --- | --- | --- |
| `listTemplates()` | 无 | 同步返回 `{id, name}[]` |
| `exportNsis(destination)` | 受信任的目标目录 | 导出主脚本与四个包含文件，返回文件绝对路径数组，拒绝覆盖 |
| `initProject(options?)` | 可选 `cwd`、`appDir`、`project`、`template` | 新工程的绝对路径，文件已存在时拒绝覆盖 |
| `build(options?)` | 可选 `cwd`、`appDir`、`project`、`target`、`arch`、`formats`、`output`、`delivery`、`dryRun`、`onProgress` | `target`、`arch`、`formats`、`outputDir`、`artifacts`、`dryRun`，实际打包另有 `appOutDir`，文件包另有 `manifest` |
| `verifyManifest(file)` | `erb-manifest.json` 路径 | 如 `{"count":3}`，校验所有列出的文件 |

Windows NSIS 可选 `delivery` 为 `offline`、`fixed`、`latest` 或 `all`。显式指定时结果包含 `delivery`，真实 Windows NSIS 构建另含外壳增量 `shellBytes`。异步函数失败时拒绝 Promise。设置 `dryRun: true` 只预检，返回空的产物数组。相对 `project` 和 `appDir` 以 `cwd` 为准，`output` 相对业务应用目录。

## WebView2 安装宿主

本地进程通信不提供 HTTP 端点。宿主只接收内置安装页的消息。页面发送 `ready`，随后使用形如 `#1|check` 和 `#2|0|install:samples` 的递增操作号，第二个示例的 0 表示不开机启动。宿主以同一操作号返回 `checking`、`checked`、`installing`、`success` 或 `error`。示例节选如下。

```json
{"type":"state","operation":1,"phase":"checked","stage":1,"freeMB":12000,"requiredMB":450,"components":[],"code":"0"}
```

卸载页仅能确认 `remove`、`remove-cache` 或取消。全机安装使用固定目录，管理员进程不会运行品牌 WebView。详见 [原生协议](../native/README.md)。

## 命令行输出

在 CLI 中使用 `--json`，标准输出仅含一行 JSON，进度日志写入标准错误。成功退出码为 0，失败为 1。例如运行 `erb verify --manifest release/win/erb-manifest.json --json` 时可得到下列响应，实际请求标识每次生成。

```json
{"result":true,"code":"OK","data":{"count":3},"message":"","request_id":"1e7bd93b-6e87-45f0-8163-270cbadae624"}
```

失败时 `result` 为 false，`code` 为 `ERB_ERROR`，`data` 为 null，`message` 提供错误提示。未指定 `--json` 时，构建命令最后一行是结果对象，其他命令输出可读消息或文件路径。

## 工作区内部函数

本地桌面工具使用类型化函数和 Electron IPC，不启动 HTTP 后台。

| 函数 | 输入 | 返回 |
|---|---|---|
| parseProject | unknown | 通过版本和字段校验的 Project，否则抛出错误 |
| createProject | 模板名称 | 新的独立工程 |
| compileHtml | 工程与 preview、windows 或 onboarding | 仅引用本地内容的 HTML 字符串 |
| createInstaller | 工程、应用目录和目标平台 | 产物路径及输出目录 |

## 桌面 IPC

下列调用通过隔离的 preload 暴露给本地设计器主框架，全部返回 Promise。打开、保存与构建使用原生文件对话框。失败时拒绝 Promise，调用方显示中文错误提示。没有新增 HTTP 路由。

| 接口 | 通道 | 参数 | 返回示例 |
| --- | --- | --- | --- |
| window.studio.initial | studio:initial | 无 | 启动参数指定的工程，无指定时 null |
| window.studio.document | studio:document | initial 或 open | 工程 project、文件 file、会话 id、版本摘要 revision、是否需另存 compact，取消时 null |
| window.studio.write | studio:write | 会话 id 或 undefined、Project、是否另存 | 返回更新后的文件信息，取消时 null。文件被外部修改时拒绝覆盖 |
| window.studio.chooseApp | studio:app | 无，原生目录选择 | directory（用户选择的真实目录）、app、logo、components、placeholder，取消时 null |
| window.installation.prepare | studio:prepare | download 或 import，导入时传可信 SHA-256 | 工具版本，取消时 null |
| window.installation.onProgress | studio:progress | 回调接收阶段文本 | 返回取消监听函数 |
| window.installation.artifact | studio:artifact | folder、verify 或 launch | 仅使用最近成功构建的目录和清单，返回操作结果，清单变化时拒绝启动 |
| window.studio.open | studio:open | 无 | 展开后的完整工程，取消时 null |
| window.studio.save | studio:save | Project | true，取消时 false |
| window.studio.build | studio:build | Project 和 win、mac 或 linux | 输出目录字符串，取消时 null |
| window.installation.exportNsis | studio:export-nsis | 无，通过原生对话框选目录 | 返回目录路径，取消时 null，已有同名文件时拒绝覆盖 |
| window.installation.preflight | studio:preflight | Project、目标 win/mac/linux、可选 Windows 分发方式 offline/fixed/latest/all | `{"id":"...","appDir":"D:/app","outputDir":"D:/app/release/win","arch":"x64","formats":["nsis"],"components":0,"testOnly":false,"files":[]}`，取消时 null |
| window.installation.build | studio:confirm-build | preflight 返回的 id | `{"outputDir":"D:/app/release/win","arch":"x64","formats":["nsis"],"shellBytes":500000,"files":[{"name":"demo-Setup.exe","size":100000000}]}` |

以上三个安装策略接口在 1.0 新增，均为 Electron IPC invoke。预检使用 CLI 的 dry-run，校验工程、目录、分发及组件配置，不执行安装脚本。仅最近一次预检有效，令牌绑定主进程持有的工程快照与所选应用目录，15 分钟后过期，确认时即消耗。文件大小使用字节，shellBytes 只在 Windows NSIS 封装后存在。

## CLI 与函数

- loadProject(file) 接受完整工程或精简模板配置，返回展开的 Project。示例见[构建手册](Build.md)。checkProject(project) 检查流程与注册组件，失败抛错。
- validateProject(project, actions) 返回问题字符串数组。runWorkflow(flow, host, signal) 由宿主响应页面、条件与动作，详见[执行约定](Workflow.md)。
- createInstaller 接收 project、projectDir、target，以及可选 arch、formats、output、dryRun 和 onProgress。产物清单由对外的 build 函数生成。
- Windows 页面只可向 WebView2 宿主发出约定字符串。首个 `ready` 触发窗口和页面显示，重复发送仅刷新状态。响应包含 phase、path、freeMB 和 components。参阅[消息清单](../native/README.md)。
- showOnboarding() 通过隔离的首次引导窗口返回 skipped、completed 或 dismissed。页面通过 window.erbOnboarding 的 done、dismiss、minimize 通知宿主，只有 done 写入完成标记。
- defineComponent、defineAction 和 defineTemplate 需从可信静态模块注册。详见[组件与模板扩展](Extensions.md)。

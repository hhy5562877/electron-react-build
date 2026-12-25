# ERB 0.2 接口

## 独立 Node API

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
| `initProject(options?)` | 可选 `cwd`、`appDir`、`project`、`template` | 新工程的绝对路径，文件已存在时拒绝覆盖 |
| `build(options?)` | 可选 `cwd`、`appDir`、`project`、`target`、`arch`、`formats`、`output`、`dryRun`、`onProgress` | `target`、`arch`、`formats`、`outputDir`、`artifacts`、`dryRun`，实际打包另有 `appOutDir`，文件包另有 `manifest` |
| `verifyManifest(file)` | `erb-manifest.json` 路径 | 如 `{"count":3}`，校验所有列出的文件 |

以上函数失败时拒绝 Promise。设置 `dryRun: true` 只预检，返回空的产物数组。相对 `project` 和 `appDir` 以 `cwd` 为准，`output` 相对业务应用目录。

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
| window.studio.open | studio:open | 无 | 展开后的完整工程，取消时 null |
| window.studio.save | studio:save | Project | true，取消时 false |
| window.studio.build | studio:build | Project 和 win、mac 或 linux | 输出目录字符串，取消时 null |

## CLI 与函数

- loadProject(file) 接受完整工程或精简模板配置，返回展开的 Project。示例见[构建手册](Build.md)。checkProject(project) 检查流程与注册组件，失败抛错。
- validateProject(project, actions) 返回问题字符串数组。runWorkflow(flow, host, signal) 由宿主响应页面、条件与动作，详见[执行约定](Workflow.md)。
- createInstaller 接收 project、projectDir、target，以及可选 arch、formats、output、dryRun 和 onProgress。产物清单由对外的 build 函数生成。
- Windows 页面只可向 WebView2 宿主发出约定字符串。首个 `ready` 触发窗口和页面显示，重复发送仅刷新状态。响应包含 phase、path、freeMB 和 components。参阅[消息清单](../native/README.md)。
- showOnboarding() 通过隔离的首次引导窗口返回 skipped、completed 或 dismissed。页面通过 window.erbOnboarding 的 done、dismiss、minimize 通知宿主，只有 done 写入完成标记。
- defineComponent、defineAction 和 defineTemplate 需从可信静态模块注册。详见[组件与模板扩展](Extensions.md)。

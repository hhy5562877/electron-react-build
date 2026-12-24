# ERB 0.1 接口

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
- createInstaller 接收 project、projectDir、target，以及可选 dryRun 和 onProgress。CLI 的最后一行为 JSON，例如 `{"outputDir":"D:\\demo\\release\\win","artifacts":[]}`。dryRun 不写产物。
- Windows 页面只可向 WebView2 宿主发出约定字符串。首个 `ready` 触发窗口和页面显示，重复发送仅刷新状态。响应包含 phase、path、freeMB 和 components。参阅[消息清单](../native/README.md)。
- showOnboarding() 通过隔离的首次引导窗口返回 skipped、completed 或 dismissed。页面通过 window.erbOnboarding 的 done、dismiss、minimize 通知宿主，只有 done 写入完成标记。
- defineComponent、defineAction 和 defineTemplate 需从可信静态模块注册。详见[组件与模板扩展](Extensions.md)。

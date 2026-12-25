# Windows 安装宿主

Windows x64 安装外壳使用 C++、静态 WebView2 Loader 和当前用户权限运行。外壳内嵌离线 HTML 与完整的 electron-builder NSIS 包，按需释放到当前用户的本地临时目录，校验 SHA-256，等待进程退出后移除临时安装文件。安装、升级、快捷方式和卸载记录由 NSIS 管理。发布时对内包与外壳分别签名，更新服务使用内包及关联的更新元数据。

## 构建

Windows 10 1703 或以上的 x64 系统，需要 Node.js、Visual Studio C++ x64 Build Tools、Windows 10 或 11 SDK，以及系统的 curl.exe 和 tar.exe。首次构建从 Microsoft NuGet 下载 WebView2 SDK 1.0.3967.48 并校验 SHA-256。离线构建可预置对应的原始 NuGet 文件到 `native/.cache/webview2-1.0.3967.48.zip`。分发前请检查包内 LICENSE.txt 和 NOTICE.txt 的条款。

通常由项目 CLI 自动调用。单独使用时，从仓库根目录执行以下命令。

```powershell
node native/pack.mjs --html ui.html --installer app-nsis.exe --out app-Setup.exe --app-id com.example.app --exe app.exe --width 720 --height 460
```

- 仅接收可信构建产物。HTML 为 UTF-8 单文件，资源内联，最大 32 MiB。内包上限 1 GiB，默认当前用户安装。全机模式只提升验证过的 NSIS 内包，路径固定在 64 位 Program Files 目录。
- `--app-id` 必须与内包一致。已配置 `nsis.guid` 时通过 `--guid` 传入同一个 UUID。已安装位置从 HKCU 的 InstallLocation 读取。
- `--exe` 是实际主程序文件名。默认路径为 `%LOCALAPPDATA%\Programs\<去掉扩展名的程序名>`，可通过 `--product-dir` 指定文件夹名，`--icon` 接受 ICO。尺寸默认为 720 × 460，单边允许 240 至 2400。
- 缺少 WebView2、初始化或首次导航失败、20 秒内未完成页面握手时，进入 NSIS 原生向导。可用 `--native` 强制进入向导。WebView2 运行时和 Electron 都无需在安装过程中下载。WebView2 配置目录保存在 `%LOCALAPPDATA%\InstallerWebView\<GUID>`。
- 静默转发仅支持 `/S`、`--updated`、`--force-run`、`--no-desktop-shortcut`、`--keep-shortcuts`、`--components=组件列表`、`/currentuser` 及末尾的 `/D=绝对路径`。宿主拒绝未知参数、盘符根目录、网络路径、重解析点和与当前产品无关的非空目标。升级时保留原有安装路径。

## 可选数据组件

在可信业务项目的 `package.json` 顶层声明组件，示例文件放在业务根目录下的 `optional/samples.json`。

```json
{
  "erb": {
    "components": [
      { "id": "samples", "label": "示例素材", "file": "optional/samples.json", "selected": true }
    ]
  }
}
```

最多支持 8 项，每项一个文件，单文件上限 8 MiB。ID 最长 24 位，以小写字母开头，仅使用小写字母、数字、下划线或短横线。文件名限英文字母、数字、下划线、短横线，扩展名支持 json、txt、csv、png、jpg、webp。JSON 和文本使用 UTF-8，图片检查文件头。构建器拒绝命令、可执行文件、越界路径及链接。自定义 `build.files` 时请排除 `optional/**`，避免将源文件重复放入 app.asar。与自定义 NSIS include 或 script 互斥。

Windows 构建器生成 NSIS include 和供宿主读取的清单。选中数据安装到 `resources/erb-components/<id>.<扩展名>`。用户选择随 HKCU 或 HKLM 安装记录保存，升级时继承，卸载时清除。新安装的原生回退向导使用配置默认值。此能力只分发静态数据，不执行脚本或第三方运行库安装器。

## 页面通信

宿主收到首个 `ready` 后显示窗口，按实际客户区设置 WebView2 的尺寸并显式显示页面。最小化时隐藏 WebView2 并保留有效尺寸，恢复时重新同步。窗口或控件首次显示失败时进入原生向导。

宿主仅提供内存中的 `https://installer.invalid/index.html`，拦截导航、新窗口和外部资源。页面先监听 `window.chrome.webview` 的 `message` 事件，再调用 `window.chrome.webview.postMessage("ready")`。消息为固定字符串，不接受页面提供的路径或程序参数。

| 指令 | 行为 |
| --- | --- |
| `ready`、`#1\|check` | 获取当前状态，按安装内容和临时文件所需空间检查容量，等待 `checked` 或 `error` |
| `browse` | 打开系统文件夹选择器，自动附加产品子目录 |
| `install`、`install-no-desktop` | 运行内包，后者关闭桌面快捷方式。创建能力取决于内包配置 |
| `install:samples`、`install-no-desktop:samples` | 冒号后传入逗号分隔的组件 ID，留空表示取消全部，省略冒号表示继承已有选择或默认值 |
| `launch` | 仅在安装成功后启动指定程序并退出 |
| `close`、`minimize`、`drag` | 窗口控制。安装执行期间禁止关闭 |

新页面使用递增操作号，例如 `#2|1|install:samples`。开机启动标志 1 为开启，0 为关闭。页面只接受当前操作号的结果。用户范围的卸载确认页可发送 `remove` 或 `remove-cache`，关闭即取消，全机卸载使用原生确认。

事件的 `data` 为对象，含 `type: "state"`、`phase`、`path`、`installed`、`freeMB`、`error`、`code`。阶段可为 `ready`、`checking`、`checked`、`installing`、`success`、`error`。磁盘单位为 MiB，错误码为字符串。宿主报告执行阶段和进程结果，无逐文件解压百分比。

事件还带有 `operation`、`stage`、`requiredMB`、`installedVersion`、`recovering`、`uninstall` 和 `autoLaunch`。状态同时包含 `components` 数组，每项由 `id`、`label` 和布尔值 `selected` 组成。未配置组件时返回空数组。

## 验证

- `node native/smoke.mjs` 编译空操作测试程序，验证 WebView2 实际启动和消息、参数转发、路径拒绝、原生通道与错误码。需要 WebView2 Runtime。
- `node native/lifecycle.mjs` 需要可交互的 Windows 桌面和 WebView2 Runtime。脚本使用独立随机 appId、程序名和专用空目录，先无参数打开实包，核对可见子窗口与 modern 欢迎页的背景、按钮像素，最小化再恢复后复查。随后验证外壳静默安装、内包原位升级 1.0.0 到 1.0.1、卸载后的注册项和文件清理。若归属检查失败则中止并保留现场。此测试不连接线上更新服务。

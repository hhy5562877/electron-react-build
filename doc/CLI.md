# ERB 命令行与诊断

在已安装 ERB 的 Electron 工程中执行 `pnpm exec erb` 或 `npx --no-install erb`。下面的例子使用前者。请先编译业务应用，确保 `package.json` 中的 `main` 入口存在。

## 从初始化到构建

```powershell
pnpm exec erb init --interactive
pnpm exec erb studio
pnpm exec erb preview
pnpm exec erb inspect --win
pnpm exec erb doctor --win --strict
pnpm exec erb build --win --progress --json
pnpm exec erb analyze --manifest release/win/erb-manifest.json
```

- 交互式初始化可输入模板编号或标识，默认选择 `skyline`。按 Enter 接受默认文件名。确认后才创建工程，已有文件受保护。自动化场景请改用 `init --template skyline --json`。
- `studio` 打开原始工程。内联配置、精简工程另存为完整快照后，通过 `--project design.erb` 或应用中的 `erb.project` 切换 CLI 引用。设计与业务源码分离时加上 `--app-dir`。
- `inspect` 按实际构建规则合并应用默认值和显式命令行参数，返回工程文件、应用身份、模板、品牌色、主题、平台、架构、格式、输出目录、组件 ID 和生效的 NSIS 策略。它执行静态预检，不编译、不签名。
- `doctor` 在预检之外检查本机平台、Node.js、Electron、目标工具和签名配置。Windows NSIS 另查 MSVC、Windows SDK、tar 和 WebView2 SDK 缓存。仅构建 ZIP 或解包目录可指定 `--format zip` 或 `--dir`。签名配置只检查常见入口，正式发行仍需验签。
- `migrate --dry-run` 建议工程格式升级补丁并保留原安装策略。它不会更改文件、旧版安装目录或注册表。详见[工程配置](Config.md)。
- `analyze` 统计基础运行时、动画播放器、离线 HTML、图片、视频、Lottie 和按内容去重后的素材字节。素材按原始数据计算，HTML 包含编码开销。添加 `--manifest` 后会核验文件摘要、应用标识和版本，返回各产物字节数及品牌包相对原生内包的增量。运行时按当前工程重新生成，不能仅凭应用版本证明设计快照相同。

## 构建机与离线准备

Windows 品牌安装器编译使用锁定版本的 WebView2 SDK。联网时运行 `pnpm exec erb tools prepare --json`，从结果的 `data.archive` 读取本机已校验归档路径。复制该 ZIP 到离线机后执行以下命令。

```powershell
pnpm exec erb tools import --from "D:\Offline\webview2.zip"
pnpm exec erb doctor --win --strict --json
```

也可导入相同版本的原始 NuGet 包。命令使用内置 SHA-256 校验，校验通过后以原子替换方式写入版本缓存。归档损坏时，重新执行 `tools prepare` 可修复缓存。该命令只管理 WebView2 SDK，MSVC、系统 SDK、Electron 运行时、业务依赖及 electron-builder 的其他缓存仍需另行准备。使用 SDK 或静态链接库时保留适用的第三方声明，检查 SDK 归档内的 `LICENSE.txt` 和 `NOTICE.txt`。

## CI 与 Node API

使用 `--json` 时标准输出只有一条含 `result/code/data/message/request_id` 的响应。`doctor` 默认返回报告；加 `--strict` 后如果存在 error 项，退出码为 1，`code` 为 `ERB_DOCTOR_FAILED`，`data.checks` 保留各检查项、状态和修复建议。warning 不会阻塞。其他命令异常仍返回 `ERB_ERROR`。构建时 `--progress` 在标准错误上逐行输出 `ERB_PROGRESS {"message":"正在编译离线安装界面"}`，接收端按前缀过滤打包器日志。

```js
import { doctor, inspect, analyze, previewMigration, prepareTools, build } from 'electron-react-builder'

const options = { target: 'win', formats: ['nsis'] }
await prepareTools()
const report = await doctor(options)
if (!report.ready) throw Error(report.checks.filter(item => item.status === 'error').map(item => item.fix).join('\n'))
console.log(await previewMigration(), await inspect(options))
const result = await build({ ...options, onProgress: console.error })
console.log(await analyze({ manifest: result.manifest }))
```

迁移预览使用 `ProjectOptions`，体积分析另接受 `manifest`，工具准备接受 `{from?: string}`。检查与诊断沿用构建参数。Node 端按 `ready` 判断是否继续。类型随 npm 包分发。

## 发布与回退

在可信发布节点保留当前及上一版本的 CLI 归档、锁文件、工程快照、签名清单和对应桌面版。用 `pnpm test:cli` 在两个独立临时项目安装同一份候选包，并用 npm、pnpm 验证类型、ESM、CommonJS、真实打包和产物清单。Windows 测试使用与示例版本一致的本地 Electron 分发目录，另测桌面 IPC、NSIS、品牌安装器和 ZIP。

恢复开发工具时切回上一版本的精确依赖和对应锁文件，同时还原兼容的设计快照。恢复最新版本时切回经过验证的候选归档或固定版本，再执行 `doctor --strict`、`inspect` 和真实构建。已发布的业务安装包默认禁止降级，修复版请提升版本号重新构建并签名。在线渠道切换与证书要求参阅[在线分发](Online.md)。

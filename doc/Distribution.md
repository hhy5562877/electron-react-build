# ERB 发布与验收

## 准备候选包

在锁文件对应的 Node.js 24 和 pnpm 12 环境运行 `pnpm package:cli` 生成 `release/cli` 中的 npm 归档。外部工程使用 `npm install -D <归档路径>` 或 `pnpm add -D <归档路径>`。运行 `pnpm test:cli` 检查独立应用接入。

在目标主机运行 `pnpm package:studio:dist`。每次构建在 `release/studio/candidate-平台-架构-随机标识/` 保存独立产物及 `studio-manifest.json`。Windows 可继续用 `pnpm package:studio` 生成工作区便携入口。独立包的设计预览无需 ERB 源码，构建业务工程时使用同版本的 CLI。

| 平台             | Studio 产物   | 独立窗口验收                                         |
| ---------------- | ------------- | ---------------------------------------------------- |
| Windows x64      | ZIP           | 解压，启动设计器，验证窗口、版本及许可               |
| macOS x64、arm64 | DMG、ZIP      | 解压 ZIP，启动设计器，挂载示例 DMG 安装到隔离目录    |
| Linux x64、arm64 | AppImage、DEB | 解压 DEB，启动设计器，将示例 AppImage 展开到隔离目录 |

运行 `node scripts/distribution-smoke.mjs <候选目录名>` 复核实际归档、SHA-256、设计画布和许可文件。仅一个候选时可省略参数。macOS、Linux 还需先运行 `pnpm build:cli` 和 `pnpm erb build --project examples/video/erb.json`。上述两端验证示例首次引导、重复启动、升级至 1.0.1 和隔离目录移除。Linux 无桌面环境可使用 `xvfb-run -a`。本地目录替换测试不连接生产更新服务器。

仅在一次性 GitHub 托管节点执行额外的系统检查。Linux 构建两版示例 DEB，检查包名、版本及系统架构，使用 APT 安装与升级，验证窗口和引导状态，再用 dpkg 清除示例并检查程序和启动链接。Windows 使用非管理员测试账户执行真实安装回归，结束后删除该账户。本机以普通用户执行 `pnpm test:nsis` 和 `pnpm test:native` 即可。

`pnpm test:cli` 对 npm、pnpm 独立项目分别计时，包含安装依赖后环境检查、初始化、配置检查及首次生成业务预览并读取校验，超过 300 秒失败。该指标不包含下载依赖或人工操作。

## 发布控制

主分支推送或合并请求触发候选检查。每次运行只打一次 CLI 归档，五个构建节点下载同一个归档并检查摘要。构建记录和候选文件保留七天。Windows 的真实窗口检查要求可交互桌面、WebView2 Runtime 和 C++ 工具链。无可用环境时需补充受信任且隔离的交互式 Windows 节点。

五个节点还分别制作[同平台离线工具](Tools.md)，验证空缓存导入和模板预览。公开发布前核对 15 份文件，包括一份 CLI、九份 Studio 分发包和五份离线工具包。GitHub Release 附带这些文件及 SHA256SUMS，npm 仅接收 CLI 归档。

正式发布需仓库维护者授权，在 GitHub 配置受保护的 `release-signing`、`release` 环境及 npm 可信发布关系。使用与根版本严格一致的 `v<版本>` 标签，手动运行工作流并选择发布。签名凭据只通过受控的签名环境提供给 Studio 打包步骤。Windows 使用 electron-builder 的 Windows 证书配置，macOS 还需 Apple 公证配置。公证验收检查已签名的应用和 Gatekeeper 评估结果。当前示例应用始终用于测试，不随 Studio 发布。

公开前复核演示应用和业务样本的全机权限、正式签名、安装升级与卸载、离线信任和在线下载取消。复核 `THIRD-PARTY-NOTICES.txt`，该文件包含前端依赖树及直接运行工具声明。Electron 随附的 Chromium 许可、用户自己的图片、字体、扩展插件、业务安装包中的 SDK 需分别核实。CI 不代替授权审查。

正式发布步骤验证归档、准备 GitHub 草稿，原样上传已测试的 npm 归档，最后公开桌面版和 SHA256SUMS。带预发布后缀的版本使用 npm 的 `next` 标签，正式版使用 `latest`。任一步骤失败时核对 npm 已公开版本及 GitHub 草稿，避免重复发布。

回退时将 npm 渠道标签恢复到上一已验收版本，并将 GitHub 推荐发行版指向原候选。保留历史归档、签名与版本清单。锁定具体依赖版本的业务工程需单独调整版本和锁文件。升级应用涉及的安装目录与用户数据按安装策略独立处理。

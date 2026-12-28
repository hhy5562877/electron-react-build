# Windows 安装引擎

## 选择安装策略

v1 工程默认沿用 electron-builder 的安装脚本。v2 工程默认启用 ERB 托管脚本。可以把以下字段放入 v2 工程根对象，或放入应用 `package.json` 的 `erb` 对象。两处同时配置时需要一致。

```json
{
  "installation": {
    "mode": "managed",
    "scope": "user",
    "allowDowngrade": false,
    "rollback": true
  }
}
```

| 模式      | 主脚本                         | 维护方式                                 |
| --------- | ------------------------------ | ---------------------------------------- |
| `legacy`  | electron-builder 默认入口      | 当前用户安装，保留原有项目行为           |
| `managed` | ERB 随包提供的 `installer.nsi` | 使用下文的安装、升级和卸载规则           |
| `custom`  | `installation.script`          | 业务工程自行维护，具体行为取决于实际脚本 |

托管和自管工程使用三段数字版本，每段 0 至 65535，禁止前导零。发布后固定 `name`、`appId`、产品名称、安装范围和自定义 GUID。托管脚本要求有效目录归属标记，不会接管旧版脚本安装的无标记目录。已有客户应继续使用原安装策略，或先完成本地数据备份、卸载旧版，再迁移到托管模式。

## 按业务接管主脚本

### 保留托管引擎并扩展

可在 Studio 的「安装策略」中展开「可选功能与运行依赖」及「系统关联与扩展脚本」。以下配置可以放在 v2 工程的 `installation` 中。仅使用需要的字段，未提供时不会强制要求以下运行库或脚本。

```json
{
  "mode": "managed",
  "scope": "user",
  "desktopShortcut": true,
  "autoLaunch": true,
  "requires": ["webview2", "vcRuntimeX64"],
  "protocols": ["myapp-doc"],
  "fileExtensions": ["mydoc"],
  "hooks": "installer/hooks.nsh"
}
```

- `installation.desktopShortcut` 和 `installation.autoLaunch` 控制是否允许设置，托管模式默认允许。`features.desktopShortcut` 和 `features.autoLaunch` 控制首次安装默认值。禁用目录自选时仍可进入其余选项。兼容旧版沿用原有桌面快捷方式开关，不提供开机启动设置。
- `requires` 在 NSIS 内校验运行库登记，静默安装也执行。WebView2 检查系统安装或当前用户安装，全机模式只认系统安装。VC++ 检查 Visual C++ 14 x64 运行库的 Installed 标记。运行库缺失返回 1150，业务方负责提供安装方法。
- `protocols` 支持最多 8 个小写字母开头的协议名，可含数字及连字符，长度 3 至 40。`fileExtensions` 支持最多 12 个长度 2 至 16 的字母数字扩展名，首字符为小写字母，使用小写且不带点。重复、保留协议及高风险扩展名会被拒绝。文件关联仅添加「打开方式」候选项。已有其他归属的协议注册会导致安装失败。启动应用时通过 `--` 分隔传入参数，应用仍需验证文件及链接。首次注册后保持集合稳定，已注册项目变更集合须另行迁移。
- `hooks` 仅允许可信应用目录内的普通 .nsh 文件，最大 1 MiB。脚本在编译和安装阶段均可能执行代码，机器模式具有系统写入权限。业务打包应排除脚本源码。

| 可选宏                              | 调用阶段                                   | 失败行为            |
| ----------------------------------- | ------------------------------------------ | ------------------- |
| `erbPreflight`                      | 恢复旧事务、验证目录和参数后，创建新事务前 | 返回 1150           |
| `erbBeforeDeploy`、`erbAfterDeploy` | 解压至暂存目录之前和之后                   | 进入安装失败处理    |
| `erbMigrate`                        | 重装或升级时切换目录前                     | 进入安装失败处理    |
| `erbAfterRegister`                  | 注册及声明的关联完成后，事务提交前         | 进入安装失败处理    |
| `erbRollback`                       | 未提交事务的恢复阶段，包含重启后恢复       | 保留事务、返回 1603 |
| `erbBeforeUninstall`                | 卸载前，工作目录和安装文件仍存在           | 中止卸载、返回 1603 |

宏以 `SetErrors` 报告失败。不要直接调用 Quit。业务写入须实现可重入的恢复和卸载逻辑。安装失败默认立即回滚，关闭即时回滚时会在下次安装前恢复。以下扩展让缺少必要资源的构建停止安装。

```nsis
!macro erbAfterDeploy
  ${IfNot} ${FileExists} "$erbStage\resources\app.asar"
    SetErrors
  ${EndIf}
!macroend
```

### 导出和接管

在业务应用根目录运行以下命令。导出目录中存在同名文件时操作会中止。

```sh
erb nsis export -o installer
```

将安装策略的 `mode` 设为 `custom`，并在同一对象设置 `"script": "installer/installer.nsi"`。脚本入口仅接受项目内普通文件，上限 1 MiB，不允许链接或父目录引用。NSIS 脚本能够在编译时及安装时执行代码，请仅构建经过审查的可信项目。业务应用的 `build.files` 应排除脚本目录。

```sh
erb nsis inspect --project erb.json
erb nsis validate --project erb.json
erb build --project erb.json --win
```

`validate` 仅检查配置、入口和两阶段结构。真实编译、签名和 Windows 安装测试仍需单独运行。ERB 已为托管及自管脚本生成 `nsis.include`，请直接在自管入口包含业务逻辑。不要同时配置 `build.nsis.script` 或 `build.nsis.include`。

| 文件              | 主要职责                                 |
| ----------------- | ---------------------------------------- |
| `installer.nsi`   | 两阶段编译、执行权限、原生向导和公共定义 |
| `guards.nsh`      | 安装互斥、应用进程检查、目录和权限边界   |
| `transaction.nsh` | 注册表快照、版本目录切换恢复、进度通知   |
| `install.nsh`     | 参数检查、版本比较、解压、可选组件和注册 |
| `uninstall.nsh`   | 卸载确认、目录归属检查和清理             |

ERB 在 electron-builder 26.18.0 的 NSIS 目标实例上替换两次编译使用的主脚本。第一次定义 `BUILD_UNINSTALLER`，生成卸载器并交给原签名流程。第二次将该卸载器嵌入安装包，继续执行原有体积校验、安装包签名和 blockmap 生成。更新 electron-builder 时须复测这一适配点。证书未配置时本地构建允许未签名产物，发布节点应启用 `forceCodeSigning` 并验证最终签名。

## 安装、升级和恢复

- `user` 使用 HKCU，默认目录是 `%LOCALAPPDATA%\Programs\<name>`。请以普通用户启动。静默安装可在命令末尾传入 `/D=盘符:\目录`。仅接受本地固定磁盘上的规范路径，不允许重解析点、驱动器根目录或被其他文件占用的目录。
- `machine` 使用 HKLM，只安装到 64 位 Program Files 下的 `<name>` 子目录。安装需要管理员权限，关闭目录自选，卸载使用原生向导。全机模式不会以管理员权限运行品牌 WebView。
- 两种范围的安装信息均在对应注册表的 `Software\<GUID>`，包含 `InstallLocation`、`ERB_Version`、`ERB_AutoLaunch` 和 `ERB_<组件 ID>`。自启写入对应范围的 Run 项，值名为 GUID。内包支持 `--erb-autolaunch=0` 或 `=1`，组件参数为 `--erb-<id>=0` 或 `=1`。升级未传参数时继承已有选择。
- 托管安装先检查运行中的同名程序，要求用户自行关闭。随后在同级 `.erb-new` 目录展开新版本，检查应用程序、SDK 元数据和卸载器。通过后将旧目录改名为 `.erb-old`，原位切换新目录并注册。应用数据应放在安装目录外。
- `Software\ERB\Transactions\<GUID>` 的 `Phase` 记录 `staging`、`switching`、`registering` 或 `committed` 阶段。`Path` 记录本次选择的目录，`Upgrade` 值为 `1` 时表示升级。升级的原注册表信息保存在 `Install` 和 `Uninstall` 子键中。
- 默认在安装区段检测到失败后立即恢复旧文件及注册表。`rollback: false` 将恢复推迟到下一次安装。安装中断后使用同一应用、同一范围重新安装。当前用户模式未传 `/D=` 时优先从事务读取目录，即使两次重命名之间暂时找不到主程序。脚本拒绝在其他位置恢复，且检查 `.erb-owner.ini` 和升级快照。切勿手动删除事务键和备份目录。
- 桌面快捷方式选择保存在 `ERB_DesktopShortcut`，支持内包参数 `--erb-desktop=0`、`--erb-desktop=1`。快捷方式及 electron-builder 原有业务文件关联在提交后写入，注册失败时不改动。ERB 声明的协议及文件关联在提交前登记，新增归属记录随事务回滚。建议不要让两套配置同时声明同一个文件类型。

## 卸载与宿主通信

宿主读取安装目录、未完成事务、版本、桌面快捷方式、自启及可选组件选择。恢复优先于版本比较。版本相同显示重新安装，较低版本默认禁止，最终以 NSIS 检查为准。启动应用失败会发送 `launch-error`，保留成功页并允许重试，`open-directory` 仅可打开宿主验证的当前安装目录。错误页提供复制诊断信息，记录最近 25 条状态的 UTC 时间、阶段和错误码，不包含目录、内容或参数。

当前用户交互式卸载先运行内嵌的品牌确认页。返回码 `0` 表示同意，`10` 表示同意并清理 `%APPDATA%\<name>\erb`，`2` 回退原生确认，其他返回码取消。普通卸载和静默卸载保留应用数据。`/S` 和 `--updated` 不展示品牌确认页。卸载前再次校验目录归属、进程及未完成事务。

内包使用 `WM_APP + 5` 通知 `ReactInstallerWindow`。`wParam` 值 1 至 5 依次表示检查、备份、解压、注册、恢复。仅用于阶段展示，最终状态以子进程退出码为准。

| 常见退出码 | 含义                                 |
| ---------- | ------------------------------------ |
| 0          | 操作成功                             |
| 5          | 路径归属或注册表权限校验失败         |
| 32         | 文件占用或同名应用运行中             |
| 87         | 路径、范围或选项无效                 |
| 183        | 目标目录或同级工作目录已被占用       |
| 740        | 当前用户安装器在提升权限的进程中运行 |
| 1150       | 缺少运行依赖或业务安装前检测失败     |
| 1223       | 用户取消授权或卸载确认               |
| 1603       | 安装区段失败                         |
| 1618       | 另一安装事务正在进行或需要恢复       |
| 1638       | 默认禁止降级                         |

## 验证

在已安装 MSVC 和 Windows SDK 的非提权 Windows x64 终端，从仓库根目录执行 `node --import tsx packages/nsis/smoke.mjs`。测试使用随机 GUID 和独立临时应用，实际运行安装、升级、降级拦截、注册失败注入、回滚与卸载。

中断测试使用临时导出的自管脚本，在首次准备、升级准备、两次目录重命名之间、目录切换后及注册后暂停。测试结束对应子进程，再次运行安装器，核验文件、组件状态、版本、事务清理和自定义目录。随后封装 `Setup.exe` 并用 `--native` 启动，通过测试脚本自动推进原生向导。全机模式仅执行编译，发布前需在隔离 Windows 环境中另行验证 UAC、全机安装、卸载及签名。

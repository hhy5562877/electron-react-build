# Windows 免安装设计器

在工作区内双击 `release/studio/Start Studio.cmd` 打开 ERB Studio，可以用当前工作区的工具链构建业务安装包。该启动器只为本次运行设置 `ERB_WORKSPACE`，不会更改系统环境变量。

需要分发设计器时，复制整个 `release/studio/win-unpacked` 文件夹，双击其中的 `ERB Studio.exe`。保留相邻的运行库、语言资源和许可证。单独的分发目录支持本地编辑、保存、打开、流程校验和交互预览。该产物未进行代码签名。

在其他开发机上构建业务安装包时，将 `ERB_WORKSPACE` 设为与设计器版本一致、已安装依赖的受信任 ERB 源码根目录，然后重启设计器。构建会执行该目录内的 CLI，需确保 Node.js 在 PATH 内，且业务项目与本机工具链满足 [构建说明](Build.md)。不要将变量指向收到的第三方工程或未知目录。

## 重新生成

在 Windows 开发机上安装锁定的工作区依赖，并确认 Electron 运行时已下载。关闭旧版设计器后在仓库根目录依次运行以下命令。打包会重建 `release/studio/win-unpacked`，请将设计工程另存到该目录以外。

```powershell
pnpm build
node scripts/package-studio.mjs
node apps/desktop/smoke.mjs --portable
```

脚本复制本机 Electron 运行时及编译后的界面、主进程和 preload。分发目录不包含开发工作区、构建工具链或业务项目。测试使用独立的临时用户目录，验证未配置工作区时的提示，以及指定工作区后能进入应用选择步骤。

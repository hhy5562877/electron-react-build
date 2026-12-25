# Windows 在线引导包

Windows x64 的 NSIS 构建始终生成带品牌界面的完整 `*-Setup.exe`。在线引导包使用 WinHTTP、系统进度窗口和 Windows 信任服务，校验通过后启动完整安装器。用户在同一套 React 页面完成安装选择，升级、降级限制和卸载沿用完整包的 NSIS 策略。

## 构建

在业务项目的 `package.json` 中配置发布目录，路径末尾须有 `/`。正式环境只接受规范的 HTTPS 域名，路径段可使用字母、数字、连字符和下划线，禁止凭据、查询串和重定向。

```json
{
  "erb": {
    "build": { "delivery": "all" },
    "distribution": {
      "baseUrl": "https://downloads.example.org/windows/",
      "expiresInDays": 30
    }
  }
}
```

| CLI | delivery | 新增产物 |
| --- | --- | --- |
| `erb build --win --offline` | `offline`，默认 | 无 |
| `erb build --win --online fixed` | `fixed` | `name-1.2.3-WebSetup.exe`，内嵌版本、字节数和 SHA-256 |
| `erb build --win --online latest` | `latest` | `name-WebSetup.exe` 和 `name-stable.erb-channel`，启动时获取渠道版本 |
| `erb build --win --all-installers` | `all` | 两种引导程序和渠道清单 |

使用三段数字版本，如 `1.2.3`。完整包大小上限为 2 GiB。正式构建需要配置 Windows 代码签名，完整包与引导包须通过系统验签，且使用相同签名证书。渠道版还需通过环境变量 `ERB_CHANNEL_KEY_FILE` 指定 P-256 PEM 私钥绝对路径，密钥置于仓库和发布目录外。公钥嵌入引导包，私钥不进入分发文件。轮换代码签名证书或渠道公钥时应启用新的发布目录并重新分发引导包。

## 静态部署与失败处理

1. 先上传 `name-1.2.3-Setup.exe`，确认返回原始字节并支持 HTTP Range。固定版始终读取此文件，请保留历史版本。不要把内部 `-nsis.exe` 作为下载目标。
2. 原子替换 `name-stable.erb-channel`。渠道清单是带签名的 UTF-8 文本，不能转换换行、添加 BOM 或重新编码。缓存应允许重新验证。有效期为 1 至 90 天，默认 30 天，务必在到期前重新签发。
3. 分发所需的 WebSetup 文件。渠道版拒绝应用标识不符、签名错误、过期或低于引导包内置版本的清单。该版本下限不会随历史下载变化，已安装应用的降级控制由 NSIS 策略决定。

下载使用 `%LOCALAPPDATA%\ERB-WebSetup` 中按摘要区分的缓存。每次启动都重新验证。网络失败最多尝试三次，支持取消后续传，服务端忽略 Range 时重新下载。取消在当前网络调用返回后生效。失败窗口可重新下载或选择本地完整安装包。若渠道尚未成功解析，回退时校验内置版本，否则校验已解析的渠道版本。正式版本的系统验签可能依赖证书链及吊销信息缓存，离线环境无法确认信任时会拒绝启动。

## 本机验证

仅在测试时使用 `"distribution": {"baseUrl":"http://127.0.0.1:8787/", "testOnly":true}`。该模式仅允许回环地址和显式非默认端口，测试文件名有 Test 标识，使用一次性渠道密钥，跳过 Windows 发布者校验。禁止将测试包用于生产分发。

在仓库运行 `node --import tsx native/online-smoke.mjs`。脚本需要 Windows C++ x64 工具链，在临时目录编译两种引导程序并启动回环 HTTP 服务，以测试专用的 `--verify-only` 验证传输、缓存、完整性、渠道签名、时效和版本限制。该参数不会启动下载文件，不覆盖正式签名证书或人工取消交互。

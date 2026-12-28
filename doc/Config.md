# ERB 工程与应用配置

## 从 Electron 应用开始

在已安装 ERB 命令行工具的应用根目录执行以下命令。使用本地开发依赖时可通过 `pnpm exec erb` 调用。

```powershell
pnpm exec erb init --template modern
pnpm exec erb validate
pnpm exec erb build --dry-run
```

初始化只创建工程文件，不改写已有文件。产品名按 `build.productName`、`productName`、`name` 的顺序读取。应用标识优先读取 `build.appId`，缺省时从包名生成 `com.example.<包名>`。正式分发前请设置自己的稳定标识。实际打包还需在应用的 `package.json` 声明 Electron 版本，编译好 `main` 指向的程序。

也可以运行 `pnpm exec erb init --interactive` 选择模板和工程文件。运行 `pnpm exec erb inspect --win` 核对最终配置，使用 `pnpm exec erb doctor --win --strict` 检查本机工具。详见[命令行与诊断](CLI.md)。

应用有版本号并且设计文件与应用清单位于同一目录时，默认创建精简的 `erb.json`，使用 `versionSource` 跟随应用版本。指定 `.erb` 后缀、将设计文件放在单独的目录或缺少应用版本时，初始化会写入包含页面与流程的完整工程快照，版本随快照保存。构建前确保快照与业务应用版本一致。

## 工程查找顺序

1. 显式 `--project` 指向的工程优先，相对路径从当前工作目录解析。默认将工程所在目录作为应用目录，可使用 `--app-dir` 分开指定。
2. 省略 `--project` 时，在应用目录的 `package.json` 中查找 `erb.project`。应用目录默认为当前工作目录。可用内联对象，也可填写应用内的相对文件路径，如 `./design/product.erb`。路径用正斜杠分隔，不允许绝对路径、上级目录或越界链接。
3. 没有 `erb.project` 时读取应用根目录的 `erb.json`。只有设计文件时也能校验和预览。如果应用已显式配置工程，`erb init` 需要另选 `--project` 文件名。

独立工程的协议、素材和 `versionSource` 都相对工程文件所在目录解析。内联工程从应用目录解析。精简工程参考[视频示例](../examples/video/erb.json)，协议和可选组件参考[办公示例](../examples/office/package.json)。

## 继承品牌模板

团队可以把公共设计放在工程内的 `design/company.json`。同一份模板可供多个产品配置引用。团队跨仓库共用时，将版本化的模板包及素材放入各自的工程目录。

```json
{
  "version": "1.1.0",
  "template": "skyline",
  "templateVersion": "2.0.0",
  "brand": { "primaryColor": "#265ACE" },
  "theme": { "font": "system", "radius": 10, "spacing": 6, "shadow": true }
}
```

产品线模板 `design/office.json` 继承公共设计，调整控件间距。

```json
{
  "version": "1.0.0",
  "extends": { "file": "./company.json", "version": "1.1.0" },
  "theme": { "spacing": 8 }
}
```

在产品的精简 `erb.json` 或内联 `erb.project` 中指定子模板。下面的产品会保留蓝色、系统字体和 8 像素间距，关闭投影并使用直角。

```json
{
  "schemaVersion": 2,
  "extends": { "file": "./design/office.json", "version": "1.0.0" },
  "app": { "name": "办公助手", "appId": "com.example.office", "versionSource": "package.json" },
  "theme": { "radius": 0, "shadow": false }
}
```

- 从上至下按字段覆盖 `brand`、`theme`，允许用空字符串清除继承的图片。替换布局时必须同时指定 `template` 和 `templateVersion`。模板不能写入应用身份、工程版本、流程、安装策略或脚本。
- 每级 `extends.file` 和品牌图片路径均以声明它的文件所在目录为基准。使用 `./` 子路径。外部模板必须为普通 JSON 文件，每份不超过 64 KiB。引用最多 8 层，拒绝链接、上级目录、循环和版本不一致。模板图片用相对路径引用 PNG、JPEG、WebP。
- 打开工程或通过 CLI 构建时重新加载模板。修改父模板版本后须更新相应引用。执行 `erb inspect --json` 核对 `template`、`templateVersion`、`primaryColor` 和 `theme`，再执行 `erb preview` 检查布局。Studio 另存完整工程会固化当前结果，不修改源配置。需要继续跟随父模板时请保留精简工程作为 CLI 入口。

## 在 package.json 中配置

可以将以下 `erb` 字段加入现有应用。此处只展示 ERB 使用的部分，应用其余字段保持不变。

```json
{
  "erb": {
    "project": {
      "schemaVersion": 1,
      "template": "modern",
      "templateVersion": "1.0.0",
      "app": {
        "name": "示例工具",
        "appId": "com.example.tools",
        "versionSource": "package.json"
      },
      "brand": { "primaryColor": "#3155C7" }
    },
    "build": {
      "target": "win",
      "arch": "x64",
      "formats": ["nsis", "zip"],
      "output": "artifacts/win"
    },
    "components": []
  }
}
```

| 字段 | 用途 |
| --- | --- |
| `erb.project` | 工程对象或工程文件路径。已使用默认 `erb.json` 的应用可省略 |
| `erb.build.target` | `win`、`mac` 或 `linux`，缺省时使用当前系统 |
| `erb.build.arch` | `x64` 或 `arm64`，当前 Windows 安装宿主使用 x64 |
| `erb.build.formats` | 目标格式数组，`["dir"]` 仅生成应用目录，需单独使用 |
| `erb.build.output` | 应用内的相对输出目录。默认使用 `release/<target>`，自定义值直接作为产物目录 |
| `erb.components` | 可选的 Windows 静态数据文件，规则见[原生宿主说明](../native/README.md) |

应用原有顶层 `build` 继续存放 electron-builder 设置。命令行和构建 API 的显式值优先于 `erb.build`。如果默认平台为 `win`，临时改用 `--linux` 时，Windows 的架构、格式和输出目录都会跳过，避免将不同平台的产物写进同一目录。更多格式和限制见[构建目标](Targets.md)。

## v2 安装配置

默认工程使用 `schemaVersion: 2` 和 `skyline` 2.0.0。经典模板版本仍为 1.0.0。旧版 v1 工程继续走 legacy。v2 工程的 installation 和可信应用的 erb.installation 同时存在时必须一致。[安装策略](NSIS.md)定义 mode、scope、script、allowDowngrade 和 rollback。

`erb migrate --dry-run` 仅列出升级到工程格式 v2 的建议补丁。首次升级请先备份旧工程并检查实际策略。未指定安装策略的 v1 工程须显式保留 `installation.mode: "legacy"` 才能继续使用原引擎。模板版本、工程格式版本和 CLI 版本各自独立。

在业务 `package.json` 的 `erb.build.delivery` 选择 offline、fixed、latest 或 all，CLI 对应 `--offline`、`--online fixed`、`--online latest`、`--all-installers`，仅作用于 Windows NSIS。在线地址与签名见[分发手册](Online.md)。

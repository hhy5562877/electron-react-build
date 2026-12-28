# 扩展与复用

工程只描述图层、交互、变量和流程。团队开发者在 packages/plugin-sdk/extensions.tsx 通过静态导入接入受审查的 TSX 组件、模板和动作。仓库内有 versionBadge 和 requiresConsent 示例。团队复用时可以将这些定义维护在 Git 工作区包或组织自己的私有 npm 包中，在工作区依赖中锁定版本并从同一入口导入。重新执行 pnpm check 和 pnpm package:studio，再用配套 CLI 编译安装包。当前仓库没有对外发布 npm 包。

## 组件

```tsx
import { defineComponent } from './index.ts'

defineComponent({
  id: 'company.productName',
  name: '产品名称',
  fields: { suffix: '后缀' },
  render: ({ layer, project }) => (
    <span>{project.app.name}{layer.prop.suffix}</span>
  ),
})
```

fields 声明的字符串属性会出现在属性面板。组件通过 onAction() 触发图层定义的动作。自定义组件只使用浏览器 API。不要在组件内拼接 HTML、解释脚本或读取系统路径。设计器、预览和打包工具必须使用同一份注册表。

## 数据与动作

- 文本可使用 `{{app.name}}`、`{{app.version}}`、`{{app.appId}}`、`{{tagline}}`。项目 variables 还可以声明其他字符串。填充色和前景色使用 primary 跟随品牌色。
- 在交互页为复选框等配置条件变量。流程可读取 agreed、desktopShortcut、autoLaunch 和自定义布尔值。Windows 托管安装器支持按安装范围写入自启项，详见 [NSIS 说明](NSIS.md)。模拟预览不会修改系统登录项。
- defineAction 接受固定 id 和异步 run 函数。参数含 project、只读 values 和 simulation。返回 true 或 false 选择流程出口。处理失败时返回 false，不向用户输出底层错误。扩展只在受限页面环境中执行。
- 依赖节点引用已注册动作。Windows 原生安装器仅支持白名单静态数据选装。第三方可执行依赖需要在受信任的业务构建中单独提供 NSIS include，按业务版本检查、验证可信来源并处理失败，不能通过 .erb 下发或执行。使用可选数据时自定义 include 互斥。
- defineTemplate 接收 id、version、create。create 必须返回带稳定页面标识的完整新工程。精简配置写入同名 template 与准确的 templateVersion。可通过 createProject('modern') 创建基础工程后修改，新模板的 template 和 templateVersion 必须和注册信息一致。

模板的入口为 welcome，自定义选项页为 options，协议弹窗为 license。macOS 和 Linux 首次运行加载 welcome，将 primary 按钮替换为「开始使用」，隐藏 link 按钮，点关闭保留下次引导机会。自定义模板应保留这些标识。布局按工程宽高设计，图片使用内联 PNG、JPEG、WebP，视频使用 MP4。轻量 Lottie 播放器接受小型内联矢量 JSON，不支持外部资源和表达式。

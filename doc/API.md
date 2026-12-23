# ERB 0.1 接口

本地桌面工具使用类型化函数和 Electron IPC，不启动 HTTP 后台。

| 函数 | 输入 | 返回 |
|---|---|---|
| parseProject | unknown | 通过版本和字段校验的 Project，否则抛出错误 |
| createProject | 模板名称 | 新的独立工程 |
| compileHtml | 工程与 preview、windows 或 onboarding | 仅引用本地内容的 HTML 字符串 |
| createInstaller | 工程、应用目录和目标平台 | 产物路径及输出目录 |

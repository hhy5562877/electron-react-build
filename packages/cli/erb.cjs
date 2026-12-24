#!/usr/bin/env node
// @ts-check
const { tsImport } = require('tsx/esm/api')
tsImport('./index.ts', __filename).catch(() => {
  console.error('ERB 命令启动失败，请确认本地依赖已安装')
  process.exitCode = 1
})

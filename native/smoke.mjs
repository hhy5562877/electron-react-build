// @ts-check
import { strict as assert } from 'node:assert'
import { spawnSync, execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cache, root, toolchain } from './build.mjs'

mkdirSync(cache, { recursive: true })
const cwd = mkdtempSync(resolve(cache, 'smoke-'))
try {
  const tc = toolchain(cwd, false)
  execFileSync(tc.cl, [...tc.flags, resolve(root, 'test.cpp'), '/Fe:stub.exe', ...tc.link],
    { windowsHide: true, cwd, stdio: 'inherit' })
  writeFileSync(resolve(cwd, 'components.json'), JSON.stringify([
    { id: 'samples', label: '示例数据', selected: false },
    { id: 'music', label: '音乐列表', selected: true }
  ]))
  writeFileSync(resolve(cwd, 'ui.html'), [
    '<!DOCTYPE html><html><body><script>',
    'const host=window.chrome.webview;',
    'host.addEventListener("message", ({data}) => {',
    'if(data.phase==="ready" && data.freeMB>0 && data.components[1].selected) host.postMessage("install-no-desktop:samples");',
    'if(data.phase==="error" && data.code==="19") host.postMessage("close");',
    '});host.postMessage("ready");',
    '</script></body></html>'
  ].join('\n'))
  execFileSync(process.execPath, [resolve(root, 'pack.mjs'), '--installer', 'stub.exe', '--html', 'ui.html',
    '--components', 'components.json',
    '--exe', 'InstallerSmokeTest-测试.exe', '--app-id', 'org.example.smoke', '--out', 'wrapper.exe'],
  { cwd, stdio: 'inherit', windowsHide: true })
  /** @param {string[]} args @param {number} code */
  function expectExit(args, code) {
    const result = spawnSync(resolve(cwd, 'wrapper.exe'), args, { cwd, timeout: 30000, windowsHide: true })
    assert.ifError(result.error)
    assert.equal(result.status, code, JSON.stringify(args))
    console.info(args.length ? args.join(' ') : 'WebView2', 'OK', result.status)
  }
  expectExit(['--native'], 13)
  expectExit(['/S', '--updated', '--force-run'], 42)
  expectExit(['/S', '/D=C:\\测试 安装目录'], 43)
  expectExit(['/S', '/D=' + cwd], 87)
  expectExit(['/S', '/D=C:\\'], 87)
  expectExit(['--invalid'], 87)
  expectExit(['/S', '--components=unknown'], 87)
  expectExit(['/S', '--components=samples,samples'], 87)
  expectExit([], 19)
} finally { rmSync(cwd, { recursive: true, force: true, maxRetries: 3 }) }

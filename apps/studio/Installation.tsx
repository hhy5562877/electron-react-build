import { useState } from 'react'
import { X, ShieldCheck, FileCode2, Save } from 'lucide-react'
import type { Editor } from '../../packages/editor/useEditor.ts'
import { installationSchema, parseProject, type Project } from '../../packages/schema/index.ts'
import { associations } from '../../packages/nsis/associations.ts'
import { Scripts } from './Scripts.tsx'
import './installation.css'

type Policy = NonNullable<Project['installation']>
export default function Installation({ editor, close }: { editor: Editor; close: () => void }) {
  const p = editor.p
  const [policy, update] = useState<Policy>(
    p.installation ?? installationSchema.parse({ mode: p.schemaVersion === 1 ? 'legacy' : 'managed' }),
  )
  const [autoLaunch, setAuto] = useState(p.features.autoLaunch)
  const [protocols, setProtocols] = useState(policy.protocols?.join(', ') ?? '')
  const [extensions, setExtensions] = useState(policy.fileExtensions?.join(', ') ?? '')
  const [hooks, setHooks] = useState(policy.hooks ?? '')
  const [scriptPath, setScriptPath] = useState(policy.script ?? 'installer/installer.nsi')
  const [tab, select] = useState<'policy' | 'script'>('policy')
  const [notice, say] = useState('')
  function mode(next: Policy['mode']) {
    const { script, ...rest } = policy
    update({
      ...rest,
      mode: next,
      scope: next === 'legacy' ? 'user' : policy.scope,
      ...(next === 'custom' ? { script: scriptPath } : {}),
    })
    say('')
  }
  function save() {
    try {
      const list = (text: string) => text.split(/[,，\s]+/).filter(Boolean)
      const draft = { ...policy }
      if (draft.mode === 'legacy') {
        delete draft.requires
        delete draft.autoLaunch
        delete draft.hooks
        delete draft.protocols
        delete draft.fileExtensions
      } else {
        if (hooks.trim()) draft.hooks = hooks.trim()
        else delete draft.hooks
        if (protocols.trim()) draft.protocols = list(protocols)
        else delete draft.protocols
        if (extensions.trim()) draft.fileExtensions = list(extensions)
        else delete draft.fileExtensions
        try {
          associations(draft)
        } catch (error) {
          say((error as Error).message)
          return
        }
      }
      const next = parseProject({
        ...p,
        schemaVersion: 2,
        installation: draft,
        features: { ...p.features, autoLaunch },
      })
      editor.commit(next)
      close()
    } catch {
      say('请检查安装策略及项目内 .nsi、.nsh 相对路径')
    }
  }
  return (
    <div role="dialog" aria-label="安装策略" className="dialog installation">
      <h3>
        安装策略
        <b />
        <button title="关闭" onClick={close}>
          <X />
        </button>
      </h3>
      <nav className="tabs">
        <button className={tab === 'policy' ? 'on' : ''} onClick={() => select('policy')}>
          <ShieldCheck />
          安装与升级
        </button>
        <button className={tab === 'script' ? 'on' : ''} onClick={() => select('script')}>
          <FileCode2 />
          NSIS 脚本
        </button>
      </nav>
      {tab === 'script' ? (
        <Scripts />
      ) : (
        <div className="policy-options">
          <label className="setting">
            脚本模式
            <select value={policy.mode} onChange={(e) => mode(e.target.value as Policy['mode'])}>
              <option value="managed">ERB 托管</option>
              <option value="custom">自管脚本</option>
              <option value="legacy">兼容旧版</option>
            </select>
          </label>
          {policy.mode === 'custom' && (
            <label className="setting">
              主脚本
              <input
                maxLength={240}
                value={policy.script ?? ''}
                placeholder="installer/installer.nsi"
                onChange={(e) => {
                  setScriptPath(e.target.value)
                  update({ ...policy, script: e.target.value })
                }}
              />
            </label>
          )}
          <label className="setting">
            安装范围
            <select
              disabled={policy.mode === 'legacy'}
              value={policy.scope}
              onChange={(e) => update({ ...policy, scope: e.target.value as Policy['scope'] })}
            >
              <option value="user">当前用户</option>
              <option value="machine">所有用户 · 需管理员权限</option>
            </select>
          </label>
          {policy.mode !== 'legacy' && (
            <>
              <label className="setting">
                失败时回滚
                <input
                  type="checkbox"
                  checked={policy.rollback}
                  onChange={(e) => update({ ...policy, rollback: e.target.checked })}
                />
              </label>
              <label className="setting">
                允许安装较低版本
                <input
                  type="checkbox"
                  checked={policy.allowDowngrade}
                  onChange={(e) => update({ ...policy, allowDowngrade: e.target.checked })}
                />
              </label>
              <label className="setting">
                默认开机自动启动
                <input
                  type="checkbox"
                  checked={autoLaunch && policy.autoLaunch !== false}
                  disabled={policy.autoLaunch === false}
                  onChange={(e) => setAuto(e.target.checked)}
                />
              </label>
              <details>
                <summary>可选功能与运行依赖</summary>
                {(['desktopShortcut', 'autoLaunch'] as const).map((key, i) => (
                  <label className="setting" key={key}>
                    {['允许创建桌面快捷方式', '允许设置开机启动'][i]}
                    <input
                      type="checkbox"
                      checked={policy[key] !== false}
                      onChange={(e) => update({ ...policy, [key]: e.target.checked })}
                    />
                  </label>
                ))}
                {(['webview2', 'vcRuntimeX64'] as const).map((key, i) => (
                  <label className="setting" key={key}>
                    {['要求 WebView2 Runtime', '要求 Visual C++ 14 x64 运行库'][i]}
                    <input
                      type="checkbox"
                      checked={policy.requires?.includes(key) ?? false}
                      onChange={(e) => {
                        const requires = new Set(policy.requires)
                        if (e.target.checked) requires.add(key)
                        else requires.delete(key)
                        update({ ...policy, requires: [...requires] })
                      }}
                    />
                  </label>
                ))}
              </details>
              <details>
                <summary>系统关联与扩展脚本</summary>
                <label className="setting">
                  URL 协议
                  <input
                    value={protocols}
                    placeholder="myapp, myapp-doc"
                    maxLength={350}
                    onChange={(e) => setProtocols(e.target.value)}
                  />
                </label>
                <label className="setting">
                  文件扩展名
                  <input
                    value={extensions}
                    placeholder="mydoc, myproject"
                    maxLength={225}
                    onChange={(e) => setExtensions(e.target.value)}
                  />
                </label>
                <label className="setting">
                  NSIS 扩展
                  <input
                    value={hooks}
                    placeholder="installer/hooks.nsh"
                    maxLength={240}
                    onChange={(e) => setHooks(e.target.value)}
                  />
                </label>
                <p>
                  已注册的关联需跨版本保持一致。扩展脚本以安装范围对应的权限执行，仅使用经审核的业务脚本。
                </p>
              </details>
            </>
          )}
          {policy.scope === 'machine' && <p>所有用户安装使用系统目录，卸载时使用原生界面。</p>}
          {policy.mode === 'custom' && <p>自管脚本会在构建时执行。安装、升级和卸载行为以脚本实现为准。</p>}
          {policy.mode === 'legacy' &&
            (hooks || protocols || extensions || policy.requires?.length || policy.autoLaunch != null) && (
              <p>兼容旧版保存后移除运行依赖、系统关联、开机启动策略和扩展脚本。</p>
            )}
          {p.schemaVersion === 1 && <p>保存后工程将升级到 v2 格式。</p>}
        </div>
      )}
      {notice && <p role="alert">{notice}</p>}
      <div className="actions">
        <button onClick={close}>取消</button>
        <button className="solid" onClick={save}>
          <Save />
          保存策略
        </button>
      </div>
    </div>
  )
}

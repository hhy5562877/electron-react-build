import { useState } from 'react'
import { X, ShieldCheck, FileCode2, Save } from 'lucide-react'
import type { Editor } from '../../packages/editor/useEditor.ts'
import { installationSchema, parseProject, type Project } from '../../packages/schema/index.ts'
import { Scripts } from './Scripts.tsx'
import './installation.css'

type Policy = NonNullable<Project['installation']>
export default function Installation({ editor, close }: { editor: Editor; close: () => void }) {
  const p = editor.p
  const [policy, update] = useState<Policy>(
    p.installation ?? installationSchema.parse({ mode: p.schemaVersion === 1 ? 'legacy' : 'managed' }),
  )
  const [autoLaunch, setAuto] = useState(p.features.autoLaunch)
  const [tab, select] = useState<'policy' | 'script'>('policy')
  const [notice, say] = useState('')
  function mode(next: Policy['mode']) {
    const { script, ...rest } = policy
    update({
      ...rest,
      mode: next,
      scope: next === 'legacy' ? 'user' : policy.scope,
      ...(next === 'custom' ? { script: script ?? 'installer/installer.nsi' } : {}),
    })
    say('')
  }
  function save() {
    try {
      const next = parseProject({
        ...p,
        schemaVersion: 2,
        installation: policy,
        features: { ...p.features, autoLaunch },
      })
      editor.commit(next)
      close()
    } catch {
      say('请检查安装策略及项目内 .nsi 相对路径')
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
                onChange={(e) => update({ ...policy, script: e.target.value })}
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
                开机自动启动
                <input type="checkbox" checked={autoLaunch} onChange={(e) => setAuto(e.target.checked)} />
              </label>
            </>
          )}
          {policy.scope === 'machine' && <p>所有用户安装使用系统目录，卸载时使用原生界面。</p>}
          {policy.mode === 'custom' && <p>自管脚本会在构建时执行。安装、升级和卸载行为以脚本实现为准。</p>}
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

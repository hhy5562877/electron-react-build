import { useState } from 'react'
import { X, Package } from 'lucide-react'
import type { Editor } from '../../packages/editor/useEditor.ts'
import { Swatch, Asset } from '../../packages/editor/Inspector.tsx'
import { parseProject, validateProject } from '../../packages/schema/index.ts'
import { actions } from '../../packages/plugin-sdk/index.ts'

export function Settings({ editor: e, build, close }: { editor: Editor; build: boolean; close: () => void }) {
  const preferred = navigator.platform.startsWith('Mac')
    ? 'macos'
    : navigator.platform.startsWith('Linux')
      ? 'linux'
      : 'windows'
  const first = e.p.targets.includes(preferred) ? preferred : e.p.targets[0]
  const [p, set] = useState(e.p),
    [result, msg] = useState(''),
    [busy, start] = useState(false),
    [target, choose] = useState<'win' | 'mac' | 'linux'>(
      ({ windows: 'win', linux: 'linux', macos: 'mac' } as const)[first],
    )
  const errors = validateProject(p, [...actions.keys()])
  async function submit() {
    try {
      const project = parseProject(p)
      if (build) {
        if (errors.length) throw Error(errors[0])
        if (!window.studio) throw Error('本地构建需从 Electron 桌面端启动')
        start(true)
        msg('正在构建…')
        const dir = await window.studio.build(project, target)
        msg(dir ? '构建完成　' + dir : '已取消')
      } else {
        e.commit(project)
        close()
      }
    } catch (err) {
      msg((err as Error).message)
    } finally {
      start(false)
    }
  }
  return (
    <div className="dialog">
      <h3>
        {build ? '构建安装包' : '品牌与应用'}
        <b />
        <button disabled={busy} title="关闭" onClick={close}>
          <X />
        </button>
      </h3>
      {build ? (
        <>
          <div className="setting">
            应用
            <span>
              {p.app.name}　v{p.app.version}
            </span>
          </div>
          <div className="setting">
            应用标识<span>{p.app.appId}</span>
          </div>
          <label className="setting">
            目标平台
            <select value={target} onChange={(ev) => choose(ev.target.value as typeof target)}>
              {p.targets.includes('windows') && <option value="win">Windows · EXE</option>}
              {p.targets.includes('macos') && <option value="mac">macOS · DMG + ZIP</option>}
              {p.targets.includes('linux') && <option value="linux">Linux · AppImage</option>}
            </select>
          </label>
          <p>{errors[0] ?? (window.studio ? '请选择已配置的 Electron 应用目录' : '请在桌面设计器中构建')}</p>
        </>
      ) : (
        <>
          {(['name', 'appId', 'version'] as const).map((k, i) => (
            <label className="setting" key={k}>
              {['应用名称', '应用标识', '版本'][i]}
              <input
                value={p.app[k]}
                onChange={(ev) => set({ ...p, app: { ...p.app, [k]: ev.target.value } })}
              />
            </label>
          ))}
          <Swatch
            label="品牌色"
            v={p.brand.primaryColor}
            on={(primaryColor) => set({ ...p, brand: { ...p.brand, primaryColor } })}
          />
          {(['logo', 'background'] as const).map((k) => (
            <div key={k} className="setting">
              <Asset
                editor={e}
                name={k === 'logo' ? '应用标志' : '品牌背景'}
                change={(src) => set({ ...p, brand: { ...p.brand, [k]: src } })}
              />
              {p.brand[k] && (
                <>
                  <img width="32" height="28" src={p.brand[k]} />
                  <button onClick={() => set({ ...p, brand: { ...p.brand, [k]: '' } })}>恢复默认</button>
                </>
              )}
            </div>
          ))}
          {Object.keys(p.variables).map((k) => (
            <label key={k} className="setting">
              {k}
              <input
                value={p.variables[k]}
                onChange={(ev) => set({ ...p, variables: { ...p.variables, [k]: ev.target.value } })}
              />
            </label>
          ))}
          {(['customDirectory', 'desktopShortcut'] as const).map((k, i) => (
            <label className="setting" key={k}>
              {['允许自定义安装目录', '默认创建桌面快捷方式'][i]}
              <input
                type="checkbox"
                checked={p.features[k]}
                onChange={(ev) => set({ ...p, features: { ...p.features, [k]: ev.target.checked } })}
              />
            </label>
          ))}
          <label>
            用户协议
            <textarea
              className="full"
              value={p.features.license}
              onChange={(ev) => set({ ...p, features: { ...p.features, license: ev.target.value } })}
            />
          </label>
        </>
      )}
      {result && <p role="status">{result}</p>}
      <div className="actions">
        <button onClick={close} disabled={busy}>
          关闭
        </button>
        <button
          className="solid"
          disabled={busy || (build && (!window.studio || !!errors.length))}
          onClick={submit}
        >
          {build ? (
            <>
              <Package />
              选择目录并构建
            </>
          ) : (
            '保存设置'
          )}
        </button>
      </div>
    </div>
  )
}

import { useState } from 'react'
import { X } from 'lucide-react'
import type { Editor } from '../../packages/editor/useEditor.ts'
import { Swatch, Asset } from '../../packages/editor/Inspector.tsx'
import { parseProject } from '../../packages/schema/index.ts'

export function Settings({ editor: e, close }: { editor: Editor; close: () => void }) {
  const [p, set] = useState(e.p),
    [result, msg] = useState('')
  function submit() {
    try {
      e.commit(parseProject(p))
      close()
    } catch (err) {
      msg((err as Error).message)
    }
  }
  return (
    <div className="dialog">
      <h3>
        品牌与应用
        <b />
        <button title="关闭" onClick={close}>
          <X />
        </button>
      </h3>
      {(['name', 'appId', 'version'] as const).map((k, i) => (
        <label className="setting" key={k}>
          {['应用名称', '应用标识', '版本'][i]}
          <input value={p.app[k]} onChange={(ev) => set({ ...p, app: { ...p.app, [k]: ev.target.value } })} />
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

      {result && <p role="status">{result}</p>}
      <div className="actions">
        <button onClick={close}>关闭</button>
        <button className="solid" onClick={submit}>
          保存设置
        </button>
      </div>
    </div>
  )
}

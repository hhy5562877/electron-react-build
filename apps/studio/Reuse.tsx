import { useState } from 'react'
import { X, Copy, FolderOpen } from 'lucide-react'
import { changes, reuse, type Part } from '../../packages/templates/reuse.ts'
import type { Project } from '../../packages/schema/index.ts'
import type { Editor } from '../../packages/editor/useEditor.ts'
export function Reuse({ source, e, close }: { source: Project; e: Editor; close: () => void }) {
  const [mode, select] = useState<Part>('template'),
    [id, pick] = useState(source.pages[0].id)
  const diff = changes(source, e.p)
  function apply() {
    try {
      const result = reuse(source, e.p, mode, id)
      e.replace(result)
      if (mode === 'page') e.go(result.pages.at(-1)!.id)
      close()
      e.say('已复用所选内容')
    } catch (err) {
      e.say((err as Error).message)
    }
  }
  return (
    <div className="dialog">
      <h3>
        <FolderOpen size={18} />
        复用工程
        <b />
        <button onClick={close}>
          <X />
        </button>
      </h3>
      <div className="setting">
        {source.app.name}
        <span>
          {source.template} v{source.templateVersion}
        </span>
      </div>
      <label className="setting">
        导入内容
        <select value={mode} onChange={(ev) => select(ev.target.value as Part)}>
          <option value="template">模板与流程</option>
          <option value="style">仅替换样式</option>
          <option value="library">组件库</option>
          <option value="page">单个页面</option>
          <option value="flow">仅替换流程</option>
        </select>
      </label>
      {mode === 'page' && (
        <label className="setting">
          复制页面
          <select value={id} onChange={(ev) => pick(ev.target.value)}>
            {source.pages.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {mode === 'template' && (
        <>
          <p>新增或修改　{diff.pages.join('、') || '无'}</p>
          <p>移除　{diff.removed.join('、') || '无'}</p>
          <p>流程　{diff.flow ? '替换' : '无变化'}</p>
          <p>保留当前应用、品牌和安装选项</p>
        </>
      )}
      {mode === 'library' && (
        <p>{source.library.map((c) => c.name + ' v' + c.version).join('、') || '该工程尚未保存组件组'}</p>
      )}
      {mode === 'style' && <p>保留当前工程的业务文案、流程与安装策略。</p>}
      <div className="actions">
        <button onClick={close}>取消</button>
        <button className="solid" disabled={mode === 'library' && !source.library.length} onClick={apply}>
          <Copy />
          确认导入
        </button>
      </div>
    </div>
  )
}

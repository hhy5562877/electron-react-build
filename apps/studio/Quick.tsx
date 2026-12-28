import { useEffect, useState, useRef } from 'react'
import { FolderOpen, Play, Package, ArrowRight, Settings2, Check } from 'lucide-react'
import type { Editor } from '../../packages/editor/useEditor.ts'
import { Asset } from '../../packages/editor/Inspector.tsx'
import { applyTemplate, templateNames } from '../../packages/templates/index.ts'
import { actions } from '../../packages/plugin-sdk/index.ts'
import { validateProject } from '../../packages/schema/index.ts'
import { Installer } from '../../packages/renderer/Installer.tsx'
import { capabilities } from '../../packages/renderer/lifecycle.ts'
import './quick.css'

function palette(src: string, on: (color: string) => void) {
  const img = new Image()
  img.onload = () => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 40
    const cx = canvas.getContext('2d')!
    cx.drawImage(img, 0, 0, 40, 40)
    const data = cx.getImageData(0, 0, 40, 40).data
    const counts = new Map<string, number>()
    for (let i = 0; i < data.length; i += 4) {
      const rgb = [...data.subarray(i, i + 3)]
      if (data[i + 3] < 150 || Math.max(...rgb) - Math.min(...rgb) < 30) continue
      const color = '#' + rgb.map((n) => (n & 0xf0).toString(16).padStart(2, '0')).join('')
      counts.set(color, (counts.get(color) ?? 0) + 1)
    }
    on([...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '')
  }
  img.src = src
  return () => {
    img.onload = null
  }
}
export default function Quick({ editor: e, show }: { editor: Editor; show: (modal: string) => void }) {
  const { p, commit, say } = e
  const [step, go] = useState(0)
  const [tone, suggest] = useState('')
  const parts = e.parts
  const [scale, fit] = useState(0.75)
  const pane = useRef<HTMLDivElement>(null)
  useEffect(() => {
    suggest('')
    if (p.brand.logo) return palette(p.brand.logo, suggest)
  }, [p.brand.logo])
  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect: r }]) =>
      fit(Math.max(0.1, Math.min(1, (r.width - 32) / p.width, (r.height - 56) / p.height))),
    )
    observer.observe(pane.current!)
    return () => observer.disconnect()
  }, [p.width, p.height])
  async function choose() {
    try {
      const app = await window.studio?.chooseApp()
      if (!app) return
      await e.readBusiness(app)
      if (app.placeholder) say('未设置 build.appId，请在发布前替换示例标识')
    } catch (err) {
      say((err as Error).message)
    }
  }
  const available = {
    customDirectory: p.installation?.scope !== 'machine',
    autoLaunch: capabilities(p).autoLaunch,
    desktopShortcut: p.installation?.desktopShortcut !== false,
  }
  const issues = validateProject(p, [...actions.keys()])
  const steps = ['选择应用', '模板', '品牌', '安装选项']
  return (
    <main className="quick">
      <section className="quick-panel">
        <nav aria-label="配置步骤">
          {steps.map((s, i) => (
            <button key={s} aria-current={step === i ? 'step' : undefined} onClick={() => go(i)}>
              {s}
            </button>
          ))}
        </nav>
        <div className="quick-form">
          {step === 0 && (
            <>
              <h2>应用信息</h2>
              {window.studio && (
                <button className="q-pick" onClick={choose}>
                  <FolderOpen size={16} />
                  读取 Electron 应用
                </button>
              )}
              {(['name', 'appId', 'version'] as const).map((k, i) => (
                <label key={k}>
                  {['应用名称', '应用标识', '版本'][i]}
                  <input
                    value={p.app[k]}
                    onChange={(ev) => commit({ ...p, app: { ...p.app, [k]: ev.target.value } })}
                  />
                </label>
              ))}
              <label>
                安装界面语言
                <select
                  value={p.locale ?? 'zh-CN'}
                  onChange={(ev) => commit({ ...p, locale: ev.target.value as 'en-US' | 'zh-CN' })}
                >
                  <option value="zh-CN">简体中文</option>
                  <option value="en-US">English</option>
                </select>
              </label>
            </>
          )}
          {step === 1 && (
            <>
              <h2>安装模板</h2>
              <div className="q-list">
                {Object.entries(templateNames).map(([id, name]) => (
                  <button
                    key={id}
                    aria-pressed={id === p.template}
                    onClick={() => {
                      try {
                        const next = applyTemplate(id, p)
                        commit(next)
                        e.go(next.pages[0].id)
                      } catch (err) {
                        say((err as Error).message)
                      }
                    }}
                  >
                    {name}
                    {p.template === id && <Check size={16} />}
                  </button>
                ))}
              </div>
            </>
          )}
          {step === 2 && (
            <>
              <h2>品牌外观</h2>
              <div className="q-line">
                {p.brand.logo && <img src={p.brand.logo} width="40" height="40" alt="品牌" />}
                <Asset
                  editor={e}
                  name="上传 Logo"
                  change={(logo) => commit({ ...p, brand: { ...p.brand, logo } })}
                />
              </div>
              <label>
                品牌色
                <input
                  type="color"
                  value={p.brand.primaryColor}
                  onChange={(ev) => commit({ ...p, brand: { ...p.brand, primaryColor: ev.target.value } })}
                />
              </label>
              {tone && (
                <button
                  className="q-line"
                  onClick={() => commit({ ...p, brand: { ...p.brand, primaryColor: tone } })}
                >
                  <span style={{ background: tone }} />
                  使用推荐色 {tone}
                </button>
              )}
              <label>
                产品标语
                <input
                  value={p.variables.tagline ?? ''}
                  onChange={(ev) => commit({ ...p, variables: { ...p.variables, tagline: ev.target.value } })}
                />
              </label>
              <Asset
                editor={e}
                name="更换背景"
                change={(background) => commit({ ...p, brand: { ...p.brand, background } })}
              />
            </>
          )}
          {step === 3 && (
            <>
              <h2>安装选项</h2>
              {(['customDirectory', 'desktopShortcut', 'autoLaunch'] as const).map((k, i) => (
                <label className="q-line" key={k}>
                  <input
                    type="checkbox"
                    checked={p.features[k] && available[k]}
                    disabled={!available[k]}
                    onChange={(ev) => commit({ ...p, features: { ...p.features, [k]: ev.target.checked } })}
                  />
                  {['允许自选安装目录', '默认创建桌面快捷方式', '默认开机启动'][i]}
                </label>
              ))}
              {parts.map((part) => (
                <label key={part.id} className="q-line">
                  <input
                    type="checkbox"
                    checked={p.componentDefaults?.[part.id] ?? part.selected}
                    onChange={(ev) =>
                      commit({
                        ...p,
                        componentDefaults: { ...p.componentDefaults, [part.id]: ev.target.checked },
                      })
                    }
                  />
                  {part.label}
                </label>
              ))}
              <label>
                用户协议
                <textarea
                  rows={6}
                  value={p.features.license}
                  onChange={(ev) => commit({ ...p, features: { ...p.features, license: ev.target.value } })}
                />
              </label>
              <button className="q-pick" onClick={() => show('installation')}>
                <Settings2 size={15} />
                安装策略与脚本
              </button>
            </>
          )}
          {issues.length > 0 && <p role="alert">{issues[0]}</p>}
        </div>
        <div className="q-buttons">
          <button onClick={() => show('preview')} disabled={!!issues.length}>
            <Play size={15} />
            交互预览
          </button>
          {step < 3 ? (
            <button className="q-primary" onClick={() => go(step + 1)} disabled={!!issues.length}>
              下一步
              <ArrowRight size={16} />
            </button>
          ) : (
            <button className="q-primary" onClick={() => show('build')} disabled={!!issues.length}>
              <Package size={16} />
              构建安装包
            </button>
          )}
        </div>
      </section>
      <div className="q-preview" ref={pane}>
        <div>
          <div className="q-caption">
            {templateNames[p.template] ?? p.template}
            <b />
            {p.width} × {p.height}
          </div>
          <div
            className="q-art"
            ref={(node) => {
              if (node) node.inert = true
            }}
            style={{ zoom: scale, width: p.width, height: p.height }}
          >
            {!issues.length && <Installer key={p.template} project={p} />}
          </div>
        </div>
      </div>
    </main>
  )
}

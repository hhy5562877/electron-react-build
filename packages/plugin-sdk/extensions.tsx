import { defineComponent, defineAction } from './index.ts'
defineComponent({
  id: 'versionBadge',
  name: '版本标签',
  fields: { prefix: '前缀' },
  render: ({ layer, project }) => (
    <span>
      {layer.prop.prefix ?? 'v'}
      {project.app.version}
    </span>
  ),
})
defineAction({ id: 'requiresConsent', run: async ({ values }) => values.agreed === true })

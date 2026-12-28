import assert from 'node:assert/strict'
import test from 'node:test'
import { layerSchema } from '../schema/index.ts'
import { alignLayers, distribute } from './arrange.ts'

test('等间距分布保持端点和锁定图层，保留原有图层顺序', () => {
  const layers = [110, 45, 30, 10].map((x, i) =>
    layerSchema.parse({
      id: String(i),
      name: '元素',
      type: 'shape',
      x,
      y: x,
      w: i === 1 ? 20 : 10,
      h: 10,
      locked: i === 2,
    }),
  )
  const ids = layers.map((l) => l.id)
  assert.deepEqual(
    distribute(layers, ids, 'x').map((l) => l.x),
    [110, 55, 30, 10],
  )
  assert.deepEqual(
    distribute(layers, ids, 'y').map((l) => l.y),
    [110, 60, 30, 10],
  )
  assert.equal(distribute(layers, ids.slice(0, 3), 'x'), layers)
  assert.equal(layers[1].x, 45)
  assert.deepEqual(
    alignLayers(layers, ids, 1).map((l) => l.x),
    [60, 55, 30, 60],
  )
  assert.deepEqual(
    alignLayers(layers, ids, 2, { width: 720, height: 460 }).map((l) => l.x),
    [710, 700, 30, 710],
  )
})

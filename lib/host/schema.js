// 宿主 schemastery 的唯一出口：业务层只见 F 构造器与 boxed 链式 API，宿主 z 本体不导出、不返回。
// boxed 包装一个宿主节点，只暴露 default／required／volatile／step／min／max／unwrap 七项：
// 前六项各返回新的 boxed（宿主节点按 schemastery 的复制式链式语义更新），unwrap 取回宿主真节点。
// F 的七个构造器全部返回 boxed；number(opts) 把 min／max／step 逐项透传给宿主 z.number()；
// objectOf 接受 boxed 映射，内部先还原成宿主真节点再交 z.object；dictOf 同口径。
// fieldOf 承接 settings 描述符（scalarType／defaultValue／ui.max）→ 字段的转换；integer 分支保留 step(1) 与 min(1)。
// toHostSchema 等价 unwrap，供 Config 导出点把 boxed 还原成宿主真 schema。
// 导出：F、fieldOf、toHostSchema。

import z from '@deepseek-ai/schemastery'

function boxed(node) {
  return Object.freeze({
    default: (value) => boxed(node.default(value)),
    required: () => boxed(node.required()),
    volatile: () => boxed(node.volatile()),
    step: (value) => boxed(node.step(value)),
    min: (value) => boxed(node.min(value)),
    max: (value) => boxed(node.max(value)),
    unwrap: () => node,
  })
}

function numberWith(options) {
  const opts = options === undefined || options === null ? {} : options
  let node = z.number()
  if (opts.min !== undefined) node = node.min(opts.min)
  if (opts.max !== undefined) node = node.max(opts.max)
  if (opts.step !== undefined) node = node.step(opts.step)
  return node
}

function shapeOf(shape) {
  const entries = Object.entries(shape === undefined || shape === null ? {} : shape)
  return Object.fromEntries(entries.map(([key, field]) => [key, toHostSchema(field)]))
}

export const F = Object.freeze({
  string: () => boxed(z.string()),
  boolean: () => boxed(z.boolean()),
  number: (options) => boxed(numberWith(options)),
  stringArray: () => boxed(z.array(z.string())),
  stringDict: () => boxed(z.dict(z.string())),
  objectOf: (shape) => boxed(z.object(shapeOf(shape))),
  dictOf: (item) => boxed(z.dict(toHostSchema(item))),
})

export function fieldOf(definition) {
  if (definition === undefined || definition === null || typeof definition !== 'object') {
    throw new TypeError('lib/host/schema: fieldOf 需要字段描述符')
  }
  let field
  if (definition.scalarType === 'boolean') field = z.boolean()
  else if (definition.scalarType === 'integer') {
    field = z.number().step(1).min(1)
    const upper = definition.ui === undefined || definition.ui === null ? undefined : definition.ui.max
    if (upper !== undefined) field = field.max(upper)
  } else field = z.string()
  return boxed(field.default(definition.defaultValue).volatile())
}

export function toHostSchema(value) {
  if (value === undefined || value === null || typeof value.unwrap !== 'function') {
    throw new TypeError('lib/host/schema: toHostSchema 只接受 boxed 字段')
  }
  return value.unwrap()
}

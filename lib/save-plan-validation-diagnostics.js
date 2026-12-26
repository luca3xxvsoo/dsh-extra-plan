function makeDiagnostic(document, taskId, field, value, message, template, line, context) {
  return {
    document,
    taskId,
    field,
    value: value === undefined || value === null ? '' : String(value),
    message,
    template: template || defaultTemplate(field, document),
    line: Number.isInteger(line) ? line : null,
    kind: context?.kind ?? (Number.isInteger(taskId) ? 'task' : 'document'),
    subjectId: context?.id ?? taskId,
    lineKind: context?.lineKind ?? (context === undefined ? 'reference' : 'actual')
  }
}

function diagnosticContext(diagnostic) {
  const document = diagnostic.document || 'plan/checklist'
  const id = diagnostic.subjectId ?? diagnostic.taskId
  const withId = (label) => Number.isInteger(id) ? label + id : label
  const kind = diagnostic.kind ?? (Number.isInteger(diagnostic.taskId) ? 'task' : 'document')
  const subject = kind === 'task' ? withId('任务') : kind === 'check' ? withId('检查')
    : kind === 'closure' ? '收尾' : kind === 'global' ? '全局验收' : '文档全局'
  const position = Number.isInteger(diagnostic.line) && diagnostic.line > 0
    ? '；' + (diagnostic.lineKind === 'reference' ? '参考位置' : '位置') + '：第 ' + diagnostic.line + ' 行' : ''
  return { document, subject, position }
}

function defaultTemplate(field, document) {
  if (field === '派遣说明') return '- 派遣说明：先读方案与验收，完成后冻结再验收'
  if (field === '验收说明') return '- 验收说明：按检查ID分组复核，漏项不得通过'
  if (field === '任务ID' || field === '检查ID') return '纠正此类标题的编号和顺序，同步更新指向它们的引用'
  if (field === '任务块') return document === 'checklist'
    ? '按方案的任务编号、文件和操作补验收任务，列出对应修改点、验收定位、期望、禁止和正式验收引用'
    : '在方案中按顺序写任务标题，列出实际文件及修改点、动作、执行组、依赖及理由和自检'
  if (field === '检查块') return document === 'plan' ? '将检查定义移到验收清单，不在方案中定义检查'
    : '在验收清单定义检查标题、验收组、取证方式、工作目录、检查动作和验收证据'
  if (field === '收尾块') return document === 'checklist'
    ? '标题单独写[收尾]；已有的验收收尾字段应保留，补期望、禁止和实际正式验收引用'
    : '标题单独写[收尾]；已有的方案收尾字段应保留，按当前全部任务补收尾依赖、动作和自检'
  if (field === '全局验收块') return document === 'plan' ? '将全局验收移到验收清单'
    : '在验收清单末尾写全局验收标题、期望、禁止和实际正式验收引用'
  if (field === '主文件' || field === '关联文件' || field === '收尾文件' || field === '文件操作') return document === 'checklist'
    ? '按方案中的对应区块填写实际文件及操作' : '填写实际文件路径与本次操作（工作区相对路径或本机明确绝对路径），不填写示例路径'
  if (field === '修改点') return '按方案中实际修改点使用唯一 M 编号'
  if (field === '对应修改点') return '填写方案中同一文件、同一操作的实际修改点编号'
  if (field === '修改位置' || field === '定位锚点') return '读取目标文件，填写范围和能定位到一行的原文'
  if (field === '生成来源' || field === '生成命令') return '填写该产物实际使用的来源或真实生成命令'
  if (field === '源编码') return '填写该修改文件的编码标签，例如 utf-8、utf-16le 或 gb18030'
  if (field === '生成产物') return '在生成动作中说明产物，也可另写生成产物字段'
  if (field === '验收定位') return '- 验收定位：修改后的符号或文件存在条件'
  if (field === '执行组') return '按任务的实际分工填写执行组'
  if (field === '依赖') return '按实际先后关系列出依赖；确实没有才写无'
  if (field === '收尾依赖') return '列出本方案中的全部数字任务，不遗漏、不重复'
  if (field === '依赖理由') return '有依赖时解释实际先后关系；无依赖才填无'
  if (field === '分组理由') return '按实际文件关联和任务分工说明分组理由'
  if (field === '修改') return '- 修改：完成一个具体动作'
  if (field === '自检') return '- 自检：运行有限纯函数检查'
  if (field === '期望') return '- 期望：可验证的结果'
  if (field === '禁止') return '- 禁止：明确的边界'
  if (field === '正式验收') return '引用验收清单中实际存在且覆盖本项的检查编号'
  if (field === '验收组') return '为该检查填写实际验收组（格式如 R1）'
  if (field === '取证方式') return '- 取证方式：只读复核'
  if (field === '工作目录') return '- 工作目录：.'
  if (field === '检查') return '- 检查：明确的只读核对动作'
  if (field === '验收证据') return '- 验收证据：命令退出0且原始结果可读'
  if (field === '独占资源') return '填写确实需要独占的资源标识；没有可省略本字段'
  return '- ' + field + '：填写非空内容'
}

export { makeDiagnostic, diagnosticContext }

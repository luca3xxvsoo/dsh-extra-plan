#!/usr/bin/env node
// step-00-跨平台写拦截.mjs — Bash/PowerShell 写意图识别的纯函数回归。
// 输入都是字符串，不执行 shell；通过不等于在 Linux/macOS/Windows 实测了宿主派发。
// 从工作区根使用本次 DSH_INSTALL_ROOT 和 --import ./pe-test/_shared/host-preload.mjs，
// 再传入本脚本路径；宿主入口虽被导入，本脚本只调用解析和判定函数。

import { createOutput, stableStringify } from '../_shared/test-output.mjs'
import { enterTestCli } from '../_shared/test-cli-report.mjs'

enterTestCli(import.meta.url, { host: true })

const output = createOutput({ argv: process.argv.slice(2) })

let pass = 0
let fail = 0
let section = 'INIT'

function errorDetail(error) {
  if (error instanceof Error) return error.stack || String(error)
  return String(error)
}

function check(label, expected, evaluate, equal = Object.is) {
  let actual
  let ok = false
  try {
    actual = evaluate()
    ok = equal(actual, expected)
  } catch (error) {
    actual = { threw: errorDetail(error) }
    ok = false
  }
  if (ok) pass += 1
  else fail += 1
  output.assertion(ok, section + ' | ' + label, expected, actual)
}

function checkJson(label, expected, evaluate) {
  check(label, expected, evaluate, (actual, wanted) => stableStringify(actual) === stableStringify(wanted))
}

async function main() {
  let bashCommandOf, bashMutationMatches, pwshCommandOf, pwshMutationMatches, pwshMutationEvidence, bashMutationEvidence
  try {
    const { registerHostDeps } = await import('../_shared/host-deps.mjs')
    await registerHostDeps()
    const { decisions } = await import('../../index.js')
    const shellMutation = await import('../../lib/shell-mutation.js')
    const {
      bashCommandOf: bashCommand,
      bashMutationMatches: bashMatches,
      pwshCommandOf: pwshCommand,
      pwshMutationMatches: pwshMatches,
    } = decisions
    bashCommandOf = bashCommand
    bashMutationMatches = bashMatches
    pwshCommandOf = pwshCommand
    pwshMutationMatches = pwshMatches
    const {
      pwshMutationEvidence: pwshEvidence,
      bashMutationEvidence: bashEvidence,
    } = shellMutation
    pwshMutationEvidence = pwshEvidence
    bashMutationEvidence = bashEvidence
  } catch (error) {
    fail += 1
    output.assertion(false, section + ' | 初始化失败', '初始化成功', { threw: errorDetail(error) })
    return
  }

  // 模拟 pre-execute 闸门的 shell 写命令判定（与 index.js 三处分支同口径）。
  function gateDeny(exec) {
    if (exec.name === 'bash') return bashMutationMatches(exec)
    if (exec.name === 'pwsh') return pwshMutationMatches(exec)
    return false
  }

// 构造 bash 工具调用（支持对象 / JSON 字符串两种 arguments 形状）。
function bashExec(cmd, shape = 'object') {
  if (shape === 'object') return { name: 'bash', arguments: { command: cmd } }
  return { name: 'bash', arguments: JSON.stringify({ command: cmd }) }
}
function pwshExec(cmd, shape = 'object') {
  if (shape === 'object') return { name: 'pwsh', arguments: { command: cmd } }
  return { name: 'pwsh', arguments: JSON.stringify({ command: cmd }) }
}

section = '[任务1] BASH_MUTATION：应拦截的 bash 写命令（验收任务1.3 + 边界）'
console.log('== [任务1] BASH_MUTATION：应拦截的 bash 写命令（验收任务1.3 + 边界） ==')
const bashShouldDeny = [
  'rm -rf /tmp/test',
  'echo "hello" > file.txt',
  'git add . && git commit -m "msg"',
  "sed -i 's/old/new/' file.txt",
  'mkdir -p newdir && cp a.txt newdir/',
  'chmod +x script.sh',
  'touch newfile.txt',
  'tee output.log',
  // sed 原地修改（收紧后仍拦截）
  "sed -n -i 's/x/y/' file.txt",
  "sed -i.bak 's/x/y/' file.txt",
  "sed --in-place 's/x/y/' file.txt",
  // 附加边界（写操作）
  'rm file.txt',
  'sudo rm -rf /var/tmp/x',
  'sudo env rm -rf /var/tmp/x',
  'sudo command rm -rf /var/tmp/x',
  'nohup env mv a.txt b.txt',
  'sudo -n env FOO=bar rm -f x',
  'sudo -p prompt rm -f x',
  'sudo --prompt=prompt rm -f x',
  'git reset HEAD~1',
  'git switch feature',
  'git clean -fd',
  'ls 2> err.txt',
  'cmd &> out.txt',
  'ln -s /etc/hosts link',
  'mv a.txt b.txt',
  'cp -r src/ dst/',
  'chown user:group file.txt',
  'nano notes.txt',       // 文本编辑器写文件：拦截（BASH_MUTATION 覆盖 nano/vim/vi）
  // 块级命令位判定：段首块关键字 then/do/else 之后仍为命令位
  'if true; then rm -f x; fi',
  'for f in a b; do rm -f $f; done',
  'while true; do touch f; done',
  'if [ -f x ]; then echo hi; else rm x; fi',
]
for (const cmd of bashShouldDeny) check('应拦截 bash: ' + cmd, true, () => gateDeny(bashExec(cmd)))

section = '[任务1] BASH_MUTATION：不应拦截的 bash 只读命令（验收任务1.4 + 边界）'
console.log('== [任务1] BASH_MUTATION：不应拦截的 bash 只读命令（验收任务1.4 + 边界） ==')
const bashShouldAllow = [
  'ls -la',
  'cat file.txt',
  'grep "pattern" file.txt',
  'git status',
  'find . -name "*.js"',
  'echo "hello"',
  'git log --oneline',
  'diff file1.txt file2.txt',
  'head -n 10 file.txt',
  'wc -l file.txt',
  // 附加边界（只读 / fd→fd 重定向 / 已知边界命令）
  'node --version',
  'git branch',
  'git diff --stat',
  'git show HEAD',
  'git grep TODO',
  'ls 2>&1',
  'echo x 1>&2',
  'which node',
  'env | grep PATH',
  'sudo -p rm true',
  'sudo --prompt rm true',
  'pwd',
  'whoami',
  'tar -tf archive.tar', // 已知边界：tar 只读列目录不拦截
  'npm ls --depth=0',    // 已知边界：npm 只读子命令不拦截
  "sed 's/-i/x/' file.txt", // sed 只读输出，参数含 -i 字符串不误拦（收紧后）
  // 块级命令位判定：参数位整词与引号内块关键字、参数位花括号不误拦
  'echo if then rm',
  'grep -rn "then rm" src/',
  'echo { rm }',
]
for (const cmd of bashShouldAllow) check('放行 bash: ' + cmd, false, () => gateDeny(bashExec(cmd)))

section = '[任务2/3] bashCommandOf 双形状（对象 / JSON 字符串）'
console.log('== [任务2/3] bashCommandOf 双形状（对象 / JSON 字符串） ==')
check('对象形状 arguments.command', 'rm x', () => bashCommandOf(bashExec('rm x')))
check('字符串 JSON arguments', 'rm x', () => bashCommandOf(bashExec('rm x', 'string')))
check('空 arguments → 空串', '', () => bashCommandOf({ name: 'bash', arguments: undefined }))
check('空 command 对象 → 空串', '', () => bashCommandOf({ name: 'bash', arguments: { command: '' } }))

section = 'PWSH 重定向矩阵：对象 / JSON arguments（A09）'
console.log('== PWSH 重定向矩阵：对象 / JSON arguments（A09） ==')
const pwshRedirectMatrix = [
  ['Write-Output x > out.txt', true], ['Write-Output x >> out.txt', true],
  ['Write-Output x 1> out.txt', true], ['Write-Output x 1>> out.txt', true],
  ['Write-Output x 2> out.txt', true], ['Write-Output x 2>> out.txt', true],
  ['Write-Output x 3> out.txt', true], ['Write-Output x 3>> out.txt', true],
  ['Write-Output x 4> out.txt', true], ['Write-Output x 4>> out.txt', true],
  ['Write-Output x 5> out.txt', true], ['Write-Output x 5>> out.txt', true],
  ['Write-Output x 6> out.txt', true], ['Write-Output x 6>> out.txt', true],
  ['Write-Output x *> out.txt', true], ['Write-Output x *>> out.txt', true],
  ['Write-Output x 2>&1', false], ['Write-Output x 1>&2', false], ['Write-Output x *>&1', false],
  ['if ($x) { Get-Content a > b }', true],
  ['$(Get-Date > f.txt)', true],
  ['@(Get-Item a > b)', true],
  // 裸 > 一律重定向：if 条件与语句级的 > 数字会写文件 4/0（比较须用 -gt）；>= 现状已判写、此处为回归锁定
  ["if ($i > 4) { 'a' }", true],
  ['$i > 4', true],
  ['$a >= 5', true],
  ["if ($a >= 5) { 'x' }", true],
  ["if ($a -ge 5) { 'x' }", false],
  ["Write-Host 'a => b'", false],
  ["Write-Output 'a > b'", false],
  ['$m = @{ k = 1 } => 2', false],
]
for (const [cmd, expected] of pwshRedirectMatrix) {
  for (const shape of ['object', 'string']) check(shape + ' arguments ' + (expected ? '拦截' : '放行') + ': ' + cmd, expected, () => gateDeny(pwshExec(cmd, shape)))
}

section = 'PowerShell 下载落盘：命令位和同命令参数'
console.log('== PowerShell 下载落盘：命令位和同命令参数 ==')
const pwshDownloadCases = [
  ["Invoke-WebRequest -Uri https://example.invalid/a -OutFile 'some file.csv'", true],
  ["IWR -Uri https://example.invalid/a -oUtF:'some file.csv'", true],
  ['Invoke-RestMethod -Uri https://example.invalid/a -OutFi file.csv', true],
  ['irm -Uri https://example.invalid/a -OutFil:file.csv', true],
  ['$resp = (iwr -Uri https://example.invalid/a -OutFile out.csv)', true],
  ['iwr -Uri https://example.invalid/a#fragment -OutFile out.csv', true],
  ['iwr -Uri https://example.invalid/a ' + String.fromCharCode(96) + '\r\n -OutFile out.csv', true],
  ['iwr <# note #> -OutFile out.csv', true],
  ['iwr -Uri https://example.invalid/a -OutBuffer 1 -OutVariable response', false],
  ['iwr -Uri https://example.invalid/a -OutFake out.csv', false],
  ["iwr -Uri 'https://example.invalid/a' -UserAgent '-OutFile'", false],
  ["Write-Output 'iwr -OutFile out.csv'", false],
  ['iwr -Uri https://example.invalid/a # -OutFile out.csv', false],
  ['iwr -Uri https://example.invalid/a # ignored; irm -OutF ignored.csv', false],
  ['iwr <# -OutFile ignored.csv #> -Uri https://example.invalid/a', false],
  ['iwr -Uri (Get-Thing -OutFile ignored.csv)', false],
  ['iwr -Uri https://example.invalid/a | Get-Thing -OutFile ignored.csv', false],
  ['iwr -Uri https://example.invalid/a; Get-Thing -OutFile ignored.csv', false],
]
for (const [cmd, expected] of pwshDownloadCases) {
  for (const shape of ['object', 'string']) check('下载落盘 ' + shape + ': ' + cmd, expected, () => gateDeny(pwshExec(cmd, shape)))
}

section = 'H3 短证据与布尔等价（纯函数，无真实 shell）'
console.log('== H3 短证据与布尔等价（纯函数，无真实 shell） ==')
const h3EvidenceCases = [
  ['pwsh bare object', pwshExec('New-Item secret.txt'), pwshMutationEvidence, { rule: 'PWSH_BARE_WORDS', value: 'New-Item' }],
  ['pwsh bare JSON', pwshExec('Set-Content secret.txt x', 'string'), pwshMutationEvidence, { rule: 'PWSH_BARE_WORDS', value: 'Set-Content' }],
  ['pwsh syntax redirect', pwshExec('Write-Output x > secret.txt'), pwshMutationEvidence, { rule: 'PWSH_MUTATION', value: '' }],
  ['pwsh assignment bare', pwshExec('$r = New-Item x.txt'), pwshMutationEvidence, { rule: 'PWSH_BARE_WORDS', value: 'New-Item' }],
  ['pwsh assignment add', pwshExec('$out = Add-Content x.txt y'), pwshMutationEvidence, { rule: 'PWSH_BARE_WORDS', value: 'Add-Content' }],
  ['pwsh return bare', pwshExec('return New-Item x.txt'), pwshMutationEvidence, { rule: 'PWSH_BARE_WORDS', value: 'New-Item' }],
  ['pwsh subexpr assign', pwshExec('$x = $(New-Item x.txt)'), pwshMutationEvidence, { rule: 'PWSH_BARE_WORDS', value: 'New-Item' }],
  ['pwsh glued foreach', pwshExec('foreach($i in 1..3){New-Item x.txt}'), pwshMutationEvidence, { rule: 'PWSH_BARE_WORDS', value: 'New-Item' }],
  ['pwsh foreach paren', pwshExec('foreach(){New-Item x.txt}'), pwshMutationEvidence, { rule: 'PWSH_BARE_WORDS', value: 'New-Item' }],
  ['pwsh subexpr redirect', pwshExec('$(Get-Date > f.txt)'), pwshMutationEvidence, { rule: 'PWSH_MUTATION', value: '' }],
  ['pwsh array redirect', pwshExec('@(Get-Item a > b)'), pwshMutationEvidence, { rule: 'PWSH_MUTATION', value: '' }],
  ['pwsh if gt redirect', pwshExec("if ($i > 4) { 'a' }"), pwshMutationEvidence, { rule: 'PWSH_MUTATION', value: '' }],
  ['pwsh bare gt redirect', pwshExec('$i > 4'), pwshMutationEvidence, { rule: 'PWSH_MUTATION', value: '' }],
  ['pwsh for gt redirect', pwshExec("for ($i = 0; $i > 0; $i--) { 'x' }"), pwshMutationEvidence, { rule: 'PWSH_MUTATION', value: '' }],
  ['pwsh ge redirect', pwshExec('$a >= 5'), pwshMutationEvidence, { rule: 'PWSH_MUTATION', value: '' }],
  ['pwsh if ge redirect', pwshExec("if ($a >= 5) { 'x' }"), pwshMutationEvidence, { rule: 'PWSH_MUTATION', value: '' }],
  ['pwsh minusge allow', pwshExec("if ($a -ge 5) { 'x' }"), pwshMutationEvidence, null],
  ['pwsh arrow allow', pwshExec("Write-Host 'a => b'"), pwshMutationEvidence, null],
  ['pwsh arrow hash allow', pwshExec('$m = @{ k = 1 } => 2'), pwshMutationEvidence, null],
  ['bash bare object', bashExec('rm -rf secret'), bashMutationEvidence, { rule: 'BASH_BARE_WORDS', value: 'rm' }],
  ['bash syntax JSON', bashExec('git add .', 'string'), bashMutationEvidence, { rule: 'BASH_MUTATION', value: '' }],
  ['pwsh stream merge', pwshExec('Write-Output x 2>&1'), pwshMutationEvidence, null],
  ['pwsh read-only', pwshExec('Get-ChildItem'), pwshMutationEvidence, null],
]
for (const [label, exec, evidenceOf, expected] of h3EvidenceCases) {
  checkJson(label + ' evidence 独立固定期望', expected, () => evidenceOf(exec))
  check(label + ' evidence 不回显命令内容', true, () => {
    const evidence = evidenceOf(exec)
    return evidence === null || !JSON.stringify(evidence).includes('secret')
  })
  checkJson(label + ' 布尔判定与证据非空一致', {
    gateDeny: expected !== null,
    evidencePresent: expected !== null,
  }, () => {
    const evidence = evidenceOf(exec)
    return { gateDeny: gateDeny(exec), evidencePresent: evidence !== null }
  })
}

section = 'cmd/cmd.exe /c 包装矩阵：写命令拦截、dir/echo 只读对照'
console.log('== cmd/cmd.exe /c 包装矩阵：写命令拦截、dir/echo 只读对照 ==')
const cmdWrapperMatrix = [
  ['cmd /c del x.txt', true],
  ['cmd.exe /c del x.txt', true],
  ['CMD.EXE /C "Remove-Item x.txt"', true],
  ['"cmd.exe" /c "del x.txt"', true],
  ['cmd /c "echo hi > out.txt"', true],
  ['cmd /c dir', false],
  ['cmd.exe /C "echo hi"', false],
  ['"CMD.EXE" /c "echo del done"', false],
]
for (const [cmd, expected] of cmdWrapperMatrix) {
  for (const shape of ['object', 'string']) check(shape + ' arguments ' + (expected ? '拦截' : '放行') + ' cmd包装: ' + cmd, expected, () => gateDeny(pwshExec(cmd, shape)))
}

section = 'PWSH 块级矩阵：块级命令位判定回归（块体内写动词拦截、参数位整词放行）'
console.log('== PWSH 块级矩阵：块级命令位判定回归（块体内写动词拦截、参数位整词放行） ==')
const pwshBlockMatrix = [
  // 拦截侧：块关键字之后、块体左花括号之后恢复命令位
  ['try { Set-Content f.txt "x" }', true],
  ['$x = 1; try { Set-Content f.txt "x" }', true],
  ['if ($true) { Set-Content f.txt "x" }', true],
  ['foreach ($f in $files) { Remove-Item $f }', true],
  ['while ($true) { New-Item -ItemType File f.txt }', true],
  ['foreach($i in 1..3){New-Item f.txt}', true],
  ['foreach(){New-Item f.txt}', true],
  ['switch ($x) { Out-File f.txt }', true],
  // 放行侧：参数位整词、空块与脚本块花括号不参与命令位判定
  ['echo if then rm', false],
  ['Get-Content if.txt', false],
  ['Write-Output { }', false],
  ['Where-Object { $_ -eq 1 }', false],
  ['Get-ChildItem -Filter Set-Content', false],
]
for (const [cmd, expected] of pwshBlockMatrix) {
  for (const shape of ['object', 'string']) check(shape + ' arguments ' + (expected ? '拦截' : '放行') + ' pwsh块级: ' + cmd, expected, () => gateDeny(pwshExec(cmd, shape)))
}

section = 'pwsh 对等回归（PWSH_MUTATION 行为不变）'
console.log('== pwsh 对等回归（PWSH_MUTATION 行为不变） ==')
const pwshShouldDeny = [
  'Remove-Item x',
  'Set-Content f.txt "x"',
  'Copy-Item a b',
  'git add .',
  'New-Item -ItemType File f.txt',
  'Out-File f.txt',
  '$r = New-Item -ItemType File f.txt',
  '$out = Add-Content f.txt y',
  'return New-Item f.txt',
  '$x = $(New-Item f.txt)',
  "for ($i = 0; $i > 0; $i--) { 'x' }",
]
for (const cmd of pwshShouldDeny) check('应拦截 pwsh: ' + cmd, true, () => gateDeny(pwshExec(cmd)))
const pwshShouldAllow = [
  'Get-ChildItem',
  'Get-Content f.txt',
  'git status',
  'Select-String "pattern" f.txt',
  'Get-Item x',
]
for (const cmd of pwshShouldAllow) check('放行 pwsh: ' + cmd, false, () => gateDeny(pwshExec(cmd)))
check('pwshCommandOf 对象形状', 'Get-ChildItem', () => pwshCommandOf(pwshExec('Get-ChildItem')))
check('pwshCommandOf 字符串 JSON', 'Get-ChildItem', () => pwshCommandOf(pwshExec('Get-ChildItem', 'string')))

section = 'B1 shell-mutation 修复专项回归（#27–#40）'
console.log('== B1 shell-mutation 修复专项回归（#27–#40） ==')
const b1Tick = String.fromCharCode(96)
const b1Cases = [
  // #27 平台引号/转义语义，以及 Bash 反引号命令替换的递归判定
  ['#27 PowerShell 双引号在反斜杠后正常闭合', pwshExec('Write-Output "C:\\tmp\\" ; Remove-Item x'), true],
  ['#27 PowerShell 子表达式内双引号在反斜杠后闭合', pwshExec('$(Write-Output "C:\\tmp\\" ; Remove-Item x)'), true],
  ['#27 Bash 反引号命令替换递归判定', bashExec('echo ' + b1Tick + 'rm -f x' + b1Tick), true],
  ['#27 Bash 双引号内反引号命令替换', bashExec('echo "' + b1Tick + 'rm -f x' + b1Tick + '"'), true],
  ['#27 Bash 子表达式内单引号反斜杠字面', bashExec("$(printf x 'a\\' ; rm -f y)"), true],
  ['#27 Bash 子表达式内反引号只读对照', bashExec('$(echo ' + b1Tick + 'date' + b1Tick + ')'), false],
  // #28 单引号字面语义（Bash 只认下一个单引号；PowerShell 连续两个单引号为字面量）
  ['#28 Bash 单引号内反斜杠为字面量', bashExec("printf x 'a\\' ; rm -f y"), true],
  ['#28 PowerShell 单引号连续两引号为字面量', pwshExec("Write-Output 'it''s ; Remove-Item x'"), false],
  ['#28 PowerShell 单引号连续两引号后的命令仍判写', pwshExec("Write-Output 'it''s'; Remove-Item x"), true],
  // #29 重定向左邻/右邻只认紧邻字符
  ['#29 PowerShell 空白隔开的减号不豁免裸 >', pwshExec('Write-Output foo- > out.txt'), true],
  // #30 command 的 -p 不吞下一词，-v/-V 查询只读终止
  ['#30 command -p 只消费自身选项', bashExec('command -p rm x'), true],
  ['#30 command -v 只查询命令位置', bashExec('command -v rm'), false],
  ['#30 command -V 只查询命令位置', bashExec('command -V rm'), false],
  // #31 Bash 命令位编辑器写目标（含引号目标）
  ['#31 vim 带引号目标', bashExec('vim "notes file.txt"'), true],
  ['#31 nano 带引号目标', bashExec("nano 'notes.txt'"), true],
  ['#31 vi 带引号目标', bashExec('vi "x"'), true],
  ['#31 vim 无目标维持放行边界', bashExec('vim'), false],
  ['#31 引号内 vim 文本是参数不是命令', bashExec('echo "vim notes.txt"'), false],
  // #32 PowerShell 块头条件内的命令继续按命令位扫描
  ['#32 PowerShell if 条件括号内命令被执行', pwshExec("if (Remove-Item x) { 'ok' }"), true],
  ['#32 PowerShell 块头与括号粘连的条件内命令', pwshExec("if(Remove-Item x){ 'ok' }"), true],
  ['#32 PowerShell 条件中的只读命令参数不误判', pwshExec("if (Test-Path Remove-Item) { 'ok' }"), false],
  // #33 命令位独立括号分组入口，参数位括号不误判
  ['#33 PowerShell 独立括号分组', pwshExec('( Remove-Item x )'), true],
  ['#33 Bash 独立括号分组', bashExec('( rm x )'), true],
  ['#33 Bash 参数位括号不误判', bashExec('echo ( rm x )'), false],
  ['#33 PowerShell 参数位括号不误判', pwshExec('Write-Output ( Remove-Item x )'), false],
  // #34 [fd]>&[fd] 是重定向词元，不切出伪命令位
  ['#34 Bash 前缀 2>&1 后 rm 仍在命令位', bashExec('2>&1 rm -f x'), true],
  ['#34 Bash 尾部流合并不切出新命令', bashExec('echo x 2>&1'), false],
  // #35 内层 shell 按 basename + 可选 .exe 识别
  ['#35 powershell.exe 内层命令', pwshExec('powershell.exe -Command "Remove-Item x"'), true],
  ['#35 pwsh.exe 内层命令', pwshExec('pwsh.exe -Command "Remove-Item x"'), true],
  ['#35 带目录路径的 powershell.exe 内层命令', pwshExec('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe -Command "Remove-Item x"'), true],
  ['#35 Bash 带路径内层 shell', bashExec("/bin/bash -c 'rm x'"), true],
  ['#35 powershell.exe 只读内层命令对照', pwshExec('powershell.exe -Command "Get-ChildItem"'), false],
  // #36 Bash 函数定义开块后保持命令位
  ['#36 Bash 粘连函数定义开块后保持命令位', bashExec('foo(){ rm -f x; }'), true],
  ['#36 Bash 引号内函数定义文本不误判', bashExec("echo 'foo(){ rm -f x; }'"), false],
  // #37 PowerShell 赋值等号两侧任意空白组合
  ['#37 PowerShell 空白后紧贴等号的赋值', pwshExec('$x =Remove-Item y'), true],
  ['#37 PowerShell 类型约束赋值同理', pwshExec('[string]$x =Remove-Item y'), true],
  ['#37 PowerShell 引号内赋值文本不误判', pwshExec("Write-Output '$x =Remove-Item y'"), false],
  // #38 引号外词内花括号组合参与收块、续块与开块
  ['#38 PowerShell 词内 }else{ 收块续块开块', pwshExec('if($t){ Get-Item x }else{ Remove-Item y }'), true],
  ['#38 PowerShell 词内 }catch{ 收块续块开块', pwshExec('try{ Get-Item x }catch{ Remove-Item y }'), true],
]
for (const [label, exec, expected] of b1Cases) check('B1 ' + label, expected, () => gateDeny(exec))
// #39 每段迭代预算耗尽返回 SHELL_UNCERTAIN；纯参数跳过不耗预算
const b1LongCondition = 'if (' + Array.from({ length: 32 }, (_, i) => '$w' + i).join(' -or ') + ') { Remove-Item x }'
checkJson('B1 #39 长条件超过迭代预算返回 SHELL_UNCERTAIN', { rule: 'SHELL_UNCERTAIN' }, () => {
  const evidence = pwshMutationEvidence(pwshExec(b1LongCondition))
  return evidence === null ? null : { rule: evidence.rule }
})
check('B1 #39 长只读参数列表不耗尽判定预算', false, () => {
  const b1LongArgs = Array.from({ length: 48 }, (_, i) => 'a' + i).join(' ')
  return gateDeny(bashExec('echo ' + b1LongArgs))
})
// #40 块内 ScriptBlock 字面量实参的花括号不是可执行块入口
checkJson('B1 #40 块内 ScriptBlock 字面量实参不开启可执行块', null, () => pwshMutationEvidence(pwshExec("if ($true) { Write-Output { Remove-Item x } }")))

}

try {
  await main()
} catch (error) {
  fail += 1
  output.assertion(false, section + ' | 未捕获异常，执行未完成', '全部断言正常完成', { threw: errorDetail(error) })
}

console.log('')
console.log('结果：' + pass + ' 通过，' + fail + ' 失败')
process.exitCode = fail === 0 ? 0 : 1

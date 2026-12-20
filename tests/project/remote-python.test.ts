import {it,expect} from 'vitest'
import {mkdtempSync,writeFileSync,rmSync,realpathSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {pythonScriptCommand,isSavedRemotePython} from '../../src/project/remote-python.js'

it('只有完整且已保存的项目内 Python 脚本适用远端版本校验',()=>{
  const req={language:'python',scriptVersion:'a'.repeat(64),inputPaths:['/study/m.py']}
  expect(isSavedRemotePython(req,'/study')).toBe(true)
  for(const change of [{scriptVersion:undefined},{previewOnly:true},{expectedCellId:'cell-1'},{language:'R'},{inputPaths:['/study-other/m.py']},{inputPaths:['/study/../m.py']},{inputPaths:['/study/m.R']}]){
    expect(isSavedRemotePython({...req,...change},'/study')).toBe(false)
  }
})

it('真实 Python 执行带空格和引号的路径，在进程中核对已保存版本，保留脚本和导入语义',()=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'dawn scripts ')))
  try {
    const path=join(dir,"mean '例子'.py")
    writeFileSync(join(dir,'helper.py'),'value=42\n')
    const code='import sys, helper\nprint(__name__, sys.argv, __file__, helper.value)\n'
    writeFileSync(path,code)
    const hash=createHash('sha256').update(code).digest('hex')
    const cmd=pythonScriptCommand('python3',path,hash,'DAWN_TEST_VERSION=')
    // The version check must not import a project module before verifying the requested file.
    writeFileSync(join(dir,'hashlib.py'),'raise RuntimeError("unexpected project import")\n')
    const run=()=>execFileSync('/bin/bash',['-c',cmd],{cwd:dir,encoding:'utf8',stdio:'pipe'})
    expect(run()).toContain('__main__')
    expect(run()).toContain(path+' 42')
    writeFileSync(path,'print(99)')
    expect(run).toThrow()
  } finally {rmSync(dir,{force:true,recursive:true})}
})

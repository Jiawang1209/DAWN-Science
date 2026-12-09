import {execFileSync} from 'node:child_process'
import {existsSync,mkdirSync,statSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
if(process.platform==='darwin'){
 mkdirSync('dist/native',{recursive:true})
 const source='scripts/pdf-ocr.swift',output='dist/native/pdf-ocr'
 const universal=existsSync(output)&&execFileSync('xcrun',['lipo','-archs',output],{encoding:'utf8'}).includes('x86_64 arm64')
 if(!universal||statSync(output).mtimeMs<statSync(source).mtimeMs){
  const root=mkdtempSync(join(tmpdir(),'dawn-ocr-build-'))
  try{
   for(const arch of ['arm64','x86_64'])execFileSync('xcrun',['swiftc','-O','-target',`${arch}-apple-macos13.0`,'-o',join(root,arch),source],{stdio:'inherit'})
   execFileSync('xcrun',['lipo','-create',join(root,'arm64'),join(root,'x86_64'),'-output',output],{stdio:'inherit'})
  }finally{rmSync(root,{recursive:true,force:true})}
 }
}

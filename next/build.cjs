const path = require('node:path')
const {execFileSync} = require('node:child_process')
const csc = path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
for (const name of ['Picker', 'IconReader', 'Focus', 'InboxStorage', 'ClipWatch', 'Relocate']) {
  execFileSync(csc, ['/nologo', '/reference:System.Security.dll', '/codepage:65001', '/target:winexe',
    '/out:' + name + '.exe', '' + name + '.cs'], {cwd:path.join(__dirname,'desktop'), stdio:'inherit'})
}

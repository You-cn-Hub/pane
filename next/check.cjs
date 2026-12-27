const fs = require('node:fs')
const {execFileSync} = require('node:child_process')
for (const dir of ['.', 'desktop']) {
  for (const name of fs.readdirSync(dir).filter(name => /[.](cjs|mjs|js)$/.test(name))) {
    execFileSync(process.execPath, ['--check', dir + '/' + name], {stdio:'inherit'})
  }
}

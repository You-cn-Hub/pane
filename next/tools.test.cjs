if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict')
const tool=require('./desktop/tools-worker.js')
assert.equal(tool('unique','a\r\na\nA\n a\n\n\na\n').output,'a\nA\n a\n\n')
assert.throws(()=>tool('constructor','x'))
assert.throws(()=>tool('unique','大'.repeat(22000)))
console.log('PASS fixed local tool allowlist, exact deduplication and UTF-8 limits')

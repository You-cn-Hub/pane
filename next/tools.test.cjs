if(!process.versions.electron&&require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const assert=require('node:assert/strict')
const tool=require('./desktop/tools-worker.js')
assert.equal(tool('unique','a\r\na\nA\n a\n\n\na\n').output,'a\nA\n a\n\n')
assert.throws(()=>tool('constructor','x'))
assert.throws(()=>tool('unique','大'.repeat(22000)))
console.log('PASS fixed local tool allowlist, exact deduplication and UTF-8 limits')
const raw=String.raw`{"a":99999999999999999999,"a":1.00e+90,"str":"a , \" [,  ]","b":[{},[]]}`
const pretty=tool('json',raw).output
assert.deepEqual(JSON.parse(pretty),JSON.parse(raw))
assert(pretty.includes('99999999999999999999')&&pretty.includes('1.00e+90'))
assert.equal(tool('json',pretty).output,pretty)
assert.match(tool('json','[1,]').status,/无效/)
assert.match(tool('json','['.repeat(65)+']'.repeat(65)).status,/嵌套/)
assert.match(tool('json','['.repeat(60)+'0,'.repeat(3000)+'0'+']'.repeat(60)).status,/过长/)
console.log('PASS JSON preserves repeated keys, numeric literals, escapes and bounds expansion')

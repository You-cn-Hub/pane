'use strict'
const paneEndpoint=(()=>{
function address(raw){
 if(typeof raw!=='string'||raw.length>512||!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}(?:\/[a-zA-Z0-9_.~/-]*)?$/.test(raw))throw Error()
 const url=new URL(raw)
 if(!url.port||url.port<1024||url.href!==(raw===url.origin?raw+'/':raw))throw Error()
 return url
}

function inspect(raw){
 if(!raw.trim())return '未填写'
 try{return address(raw.trim()).href}
 catch{return '请填本机 HTTP 地址，端口 1024–65535，不含参数或密钥'}
}
function report(a,b,ca,cb){
 const x=inspect(a),y=inspect(b)
 const describe=(v,c)=>c?'已发现（身份未核实）':v.startsWith('http:')?'格式有效，待发现':v
 if(x===y&&x.startsWith('http:'))return '两端地址相同，请分别填写两个服务地址'
 return 'A · '+describe(x,ca)+' ｜ B · '+describe(y,cb)+(ca&&cb?' ｜ 请核对身份后再授权':'')
}
return {address,report}
})()
if(typeof module!=='undefined')module.exports=paneEndpoint

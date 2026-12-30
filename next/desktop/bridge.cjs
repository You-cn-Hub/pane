const {Worker}=require('node:worker_threads')
const path=require('node:path')
module.exports=function createBridge(home){
  const worker=new Worker(path.join(__dirname,'worker.mjs'),{workerData:{home}})
  let current,dead
  function stop(error){dead=error;current?.reject(error);current=null}
  worker.on('error',stop)
  worker.on('exit',()=>stop(new Error('文件服务已停止，请重启')))
  worker.on('message',({value,error,progress})=>{
    if(progress){current?.transfer?.progress(progress);return}
    const pending=current
    current=null
    if(error)pending.reject(new Error(error))
    else pending.resolve(value)
  })
  return {
    busy:()=>!!current,
    cancel(frame,id){
      const t=current?.transfer
      if(!t||t.frame!==frame||t.id!==id)return false
      Atomics.store(t.flag,0,1)
      return true
    },
    request(msg,transfer){
      return new Promise((resolve,reject)=>{
        if(dead)return reject(dead)
        if(current)return reject(Error('操作进行中'))
        const flag=transfer?new Int32Array(new SharedArrayBuffer(4)):null
        current={resolve,reject,transfer:transfer&&{...transfer,flag}}
        try{worker.postMessage({...msg,flag})}catch(e){current=null;reject(e)}
      })
    },
    close:()=>worker.terminate()
  }
}

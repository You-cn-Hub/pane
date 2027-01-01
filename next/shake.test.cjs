'use strict'
if(require.main===module&&require('./desktop/temp.cjs').supervise(__filename))return
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const home=require('node:os').tmpdir()
const {DatabaseSync}=require('node:sqlite')
const db=new DatabaseSync(':memory:'),key=require('./desktop/hotkey.cjs').storage(db)
assert.equal(key.shake(),false)
assert.equal(key.shake(true),true)
assert.equal(key.picker(),false)
key.picker(true)
assert.equal(key.shake(false),false)
assert.equal(key.picker(),true)
db.close()
console.log('PASS shake defaults off and stays independent of file picker')
if(process.platform==='win32'){
 const source=path.join(home,'Trail.cs'),exe=path.join(home,'Trail.exe')
 fs.writeFileSync(source,`class Trail {
   static int Main(){
     var s=new Focus.Shake();
     for(int i=0;i<10;i++)if(s.Sample(i*50,i*100,48))return 1;
     s.Reset();
     for(int i=0;i<20;i++)if(s.Sample(i*40,(i%2)*12,48))return 2;
     s.Reset();
     for(int i=0;i<6;i++)if(s.Sample(i*400,(i%2)*130,48))return 3;
     s.Reset();
     for(int i=0;i<8;i++)if(s.Sample(i*80,(i%2)*70,96))return 4;
     s.Reset();
     int count=0;
     for(int i=0;i<12;i++)if(s.Sample(i*80,(i%2)*130-1800,96))count++;
     if(count!=1)return 5;
     s.Reset();
     for(int i=0;i<4;i++)if(s.Sample(i*80,(i%2)*100,48))return 6;
     return s.Sample(320,0,48)?0:7;
   }
 }`)
 const csc=path.join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
 execFileSync(csc,['/nologo','/main:Trail','/out:'+exe,source,path.resolve('desktop/Focus.cs')],{windowsHide:true})
 execFileSync(exe,[],{windowsHide:true,timeout:5000})
 console.log('PASS native shake trajectory, negative coordinates, DPI threshold, jitter, timeout and one event per hold')
}

if(require.main===module&&require('../next/desktop/temp.cjs').supervise(__filename))return
/**
 * win32 最小化 / 还原的集成测试。
 * Only control the unique WinForms fixture spawned by this test.
 */
const assert = require("node:assert");
const { spawn } = require("child_process");
const { createWinMgr } = require("../src/modules/winmgr.js");
const w = require("../src/modules/win32.js");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log("  ✓", name); pass++; }
  catch (e) { console.log("  ✗", name, "\n     ", e.message); fail++; }
}

(async () => {
  const wm = createWinMgr({ winmgrPath: "", cwd: __dirname, log: () => {} });

  console.log("最小化 / 还原完整循环");

  const path=require("node:path"),fs=require("node:fs")
  const name="WindowTest"+require("node:crypto").randomUUID().replaceAll("-","")+".exe"
  const home=require("node:os").tmpdir(),exe=path.join(home,name),source=path.join(home,"window.cs")
  fs.writeFileSync(source,'using System.Windows.Forms; class Fixture { [System.STAThread] static void Main(){Application.Run(new Form{Text="Pane integration test"});}}')
  require("node:child_process").execFileSync(path.join(process.env.WINDIR,"Microsoft.NET/Framework64/v4.0.30319/csc.exe"),["/nologo","/target:winexe","/out:"+exe,source],{windowsHide:true})
  const proc=spawn(exe,[],{windowsHide:false,stdio:"ignore"})
  try{
  await sleep(2500);

  const findMain = () => {
    const all = w.listWindows(true).filter((x) => x.pid===proc.pid);
    return all.find((x) => x.title==="Pane integration test");
  };

  await test("测试窗口已启动且有窗口", async () => {
    const m = findMain();
    assert.ok(m, "找不到测试窗口");
    assert.strictEqual(w.isOpen(m.hWnd), true);
  });

  await test("第一次 toggle 返回 minimize", async () => {
    const r = await wm.run(["toggle", "--hidden", "--process", name]);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.action, "minimize");
  });

  await test("最小化后 isOpen 为 false", async () => {
    await sleep(500);
    const m = findMain();
    assert.strictEqual(w.isOpen(m.hWnd), false);
  });

  await test("最小化后 showCmd 是 2", async () => {
    const m = findMain();
    assert.strictEqual(w.showCmdOf(m.hWnd), 2);
  });

  await test("第二次 toggle 返回 front（还原）", async () => {
    const r = await wm.run(["toggle", "--hidden", "--process", name]);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.action, "front");
  });

  await test("还原后 isOpen 为 true", async () => {
    await sleep(500);
    const m = findMain();
    assert.strictEqual(w.isOpen(m.hWnd), true);
  });

  await test("还原后 showCmd 是 1", async () => {
    const m = findMain();
    assert.strictEqual(w.showCmdOf(m.hWnd), 1);
  });

  await test("第三次 toggle 又是 minimize（可循环）", async () => {
    const r = await wm.run(["toggle", "--hidden", "--process", name]);
    assert.strictEqual(r.action, "minimize");
  });

  }finally{
    if(proc.exitCode===null&&proc.signalCode===null){
      const done=require('node:events').once(proc,'exit')
      proc.kill()
      await done
    }
  }

  console.log("\n结果: " + pass + " 通过 / " + fail + " 失败");
  process.exit(fail > 0 ? 1 : 0);
})();
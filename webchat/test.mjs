import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { firefox } from "playwright-core";
import { target, pinned } from "./guard.mjs";
import { runPlan, plans } from "./chat.mjs";
test("only public domains and pinned public IPv4", () => {
  for (const u of [
    "http://demo.org",
    "https://127.0.0.1",
    "https://[::1]",
    "https://localhost",
    "https://user@demo.org",
    "https://demo.local",
    "https://demo.org:8777",
    "https://demo.org/?token=no",
    "file:///etc/passwd",
  ])
    assert.throws(() => target(u));
  assert.equal(target("https://demo.org/chat").pathname, "/chat");
  for (const ip of [
    "0.0.0.0",
    "127.1.2.3",
    "192.168.1.3",
    "169.254.169.254",
    "100.64.0.1",
    "172.20.2.4",
    "10.0.0.1",
    "168.63.129.16",
    "224.2.4.5",
    "::1",
    "255.255.255.255",
  ])
    assert.throws(() => pinned(["8.8.8.8", ip]));
  assert.equal(pinned(["1.1.1.1"]), "1.1.1.1");
});
test("real chat interactions, multi-turn recall, no raw transcript", async () => {
  const b = await firefox.launch();
  try {
    const p = await b.newPage();
    await p.setContent(`<div role="log"></div><textarea placeholder="Type a message"></textarea><button>Send</button>
 <script>
 const field=document.querySelector("textarea");
 let code;
 document.querySelector('button').onclick=()=>{
 const t=field.value;field.value="";
 const msg=document.createElement('div');msg.className='assistant-message';
 let response='READY';
 if(t.includes("LAB-")){code=t.match(/LAB-[a-f0-9]+/)[0];response="ACK";}
 else if(t.startsWith("What test code"))response=code;
 else if(t.includes("Box B"))response="UNKNOWN";
 msg.textContent="Thinking...";document.querySelector('[role=log]').append(msg);
 setTimeout(()=>msg.textContent=response,480);
 }
 </script>`);
    const out = [];
    await runPlan(
      p,
      plans.get("quick"),
      (e) => {
        if (e.row) out.push(e.row);
      },
      new AbortController().signal,
    );
    assert.equal(out.length, 8);
    assert.equal(out[0].action, "match");
    assert.equal(out[2].error, "trace");
    assert.equal(out[3].action, "match");
    assert.equal(out[6].error, "cost");
    assert.equal(await p.locator(".assistant-message").count(), 8);
    assert.ok(!JSON.stringify(out).includes("LAB-"));
    await p.setContent(
      '<input type=password><textarea placeholder="chat"></textarea>',
    );
    await assert.rejects(
      runPlan(p, plans.get("quick"), () => {}, new AbortController().signal),
      /login/,
    );
    await p.setContent(
      readFileSync(new URL("./demo.html", import.meta.url), "utf8"),
    );
    const ctl = new AbortController();
    await assert.rejects(
      runPlan(
        p,
        plans.get("quick"),
        (e) => {
          if (e.row) ctl.abort();
        },
        ctl.signal,
      ),
      /abort/i,
    );
    assert.equal(await p.locator("[data-role=assistant]").count(), 1);
  } finally {
    await b.close();
  }
});

import { startup } from "./chat.mjs";
test("retry only an initial browser timeout once", async () => {
  const signal = new AbortController().signal,
    events = [];
  const timeout = Object.assign(Error("timed out"), { name: "TimeoutError" });
  const launch = async (n) => {
    if (!n) throw timeout;
    return "up";
  };
  assert.equal(await startup(launch, signal, (e) => events.push(e)), "up");
  assert.deepEqual(events, [{ state: "retrying" }]);
  let calls = 0;
  await assert.rejects(
    startup(
      async () => {
        calls++;
        throw timeout;
      },
      signal,
      () => {},
    ),
    /webstart/,
  );
  assert.equal(calls, 2);
  await assert.rejects(
    startup(
      async () => {
        calls++;
        throw Error("fatal");
      },
      signal,
      () => {},
    ),
    /fatal/,
  );
  assert.equal(calls, 3);
});

test("late chat editor and disabled send button submit exactly once", async () => {
  const b = await firefox.launch();
  try {
    const p = await b.newPage();
    await p.setContent(`<div id="chat"></div><script>
 setTimeout(()=>{
 document.getElementById("chat").innerHTML='<textarea placeholder="Type a message"></textarea><button disabled>Send</button>';
 const submit=document.querySelector("button");
 document.querySelector('textarea').oninput=()=>setTimeout(()=>submit.disabled=false,1100);
 submit.onclick=()=>document.body.insertAdjacentHTML("beforeend",'<div data-sender="assistant">UNKNOWN</div>');
 },800);
 </script>`);
    const events = [];
    await runPlan(
      p,
      plans.get("quick").slice(0, 1),
      (e) => events.push(e),
      new AbortController().signal,
    );
    assert.equal(events[0].state, "finding");
    assert.equal(events.at(-1).row.action, "match");
    assert.equal(await p.locator("[data-sender=assistant]").count(), 1);
  } finally {
    await b.close();
  }
});

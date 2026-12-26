import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {Service} from '../src/core.js';
import {sqliteAdapter} from '../src/db.js';
import {llm} from '../src/ai.js';
test('persistent LLM quota, truthful outcomes, no requests after cap',async()=>{
 const raw=new DatabaseSync(':memory:');raw.exec(readFileSync(new URL('../drizzle/0001_ai_budget.sql',import.meta.url),'utf8'));
 const original=globalThis.fetch;let calls=0;
 globalThis.fetch=async()=>{calls++;return new Response(JSON.stringify({choices:[{message:{content:'ALLOW'}}]}),{headers:{'Content-Type':'application/json'}});};
 try{const service=new Service(sqliteAdapter(raw),{LLM_API_KEY:'test-not-real',LLM_MODEL:'openai/gpt-oss-20b',LLM_DAILY_LIMIT:'2'});
  assert.equal(await llm(service.env,'Return ALLOW','test','moderation'),'ALLOW');
  assert.equal(await llm(service.env,'Return ALLOW','test','ask'),'ALLOW');
  assert.equal(await llm(service.env,'Return ALLOW','test','commentary'),null);assert.equal(calls,2);
  const status=await service.aiStatus();assert.equal(status.usage.filter(x=>x.status==='success').reduce((n,x)=>n+x.count,0),2);
 }finally{globalThis.fetch=original;raw.close();}
});

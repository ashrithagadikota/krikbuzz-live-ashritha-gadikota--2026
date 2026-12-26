// Unified D1/SQLite prepared-statement interface.
export const stmt=(db,sql,args=[])=>db.prepare(sql).bind(...args);
export async function all(db,sql,args=[]){return (await stmt(db,sql,args).all()).results;}
export async function one(db,sql,args=[]){return await stmt(db,sql,args).first();}
export async function run(db,sql,args=[]){return await stmt(db,sql,args).run();}
export function sqliteAdapter(raw){return {prepare(sql){return {bind(...args){return {all:async()=>({results:raw.prepare(sql).all(...args)}),first:async()=>raw.prepare(sql).get(...args)||null,run:async()=>({meta:{changes:Number(raw.prepare(sql).run(...args).changes)}}),exec:()=>raw.prepare(sql).run(...args)}}}},async batch(statements){raw.exec('BEGIN IMMEDIATE');try{let out=statements.map(s=>s.exec());raw.exec('COMMIT');return out;}catch(e){raw.exec('ROLLBACK');throw e;}}};}

import {it,expect} from 'vitest';
import {schedule,shift,closed} from '../../src/followUp.js';
import {validateExtras,refresh} from '../../src/followUpStore.js';
import {readFileSync} from 'node:fs';
const sql=readFileSync('migrations/004_follow_up.sql','utf8');
const rules=[...sql.matchAll(/\('([^']+)',(\d+),(\d+),(\d+)\)/g)].map(([,stage,a,b,c])=>({stage,first_days:+a,second_days:+b,ghost_days:+c}));
const base='2026-12-04';
const plan=(c={},n=0)=>schedule({stage_day:base,hiring_stage:'Applied',position_status:'Awaiting Decision',...c},rules,shift(base,n));
it('skips weekends',()=>{expect(shift(base,1)).toBe('2026-12-07');expect(rules).toHaveLength(10)});
it.each(rules)('$stage deadlines',r=>{
 const c=r.stage==='On-hold'?{position_status:r.stage,hold_date:base}:{hiring_stage:r.stage};
 expect(plan(c,r.first_days).state).toBe('Due today');
 expect(plan({...c,follow_up_count:1},r.second_days).state).toBe('Due today');
 expect(plan(c,r.ghost_days-1).state).not.toBe('Ghosted');
 expect(plan(c,r.ghost_days).state).toBe('Ghosted');
});
it.each(closed)('suppresses %s',position_status=>expect(plan({position_status},50).due).toBeNull());
it('handles priorities, replies and overrides',()=>{
 expect(plan({strategic_fit_score:90},4).state).toBe('Due today');
 expect(plan({last_response_date:shift(base,19)},20).state).toBe('Current');
 expect(plan({expected_decision_date:shift(base,25)},20).state).toBe('Current');
 expect(plan({stage_day:null},90).state).toBe('Needs review');
 expect(plan({position_status:'Offer Received'},90).limit).toBeNull();
 expect(plan({follow_up_count:2},16).state).toBe('Monitoring');
 expect(plan({strategic_fit_score:60,follow_up_count:1},11).state).toBe('Review before outreach');
 expect(plan({},8).state).toBe('Escalated');
});
it('validates dates and scores',()=>{
 expect(validateExtras({strategic_fit_score:101})).toBeTruthy();
 expect(validateExtras({follow_up_override:'2026-02-30'})).toBeTruthy();
});
it('guards automated writes against concurrent edits',async()=>{
 const calls=[];
 const pool={query:async(sql,args)=>{
 calls.push([sql,args]);
 if(sql.includes('FROM recruiter_tracker'))return [[{id:1,workflow_version:7,position_status:'Awaiting Decision',hiring_stage:'Applied',stage_entered_at:new Date('2020-01-01')}]];
 if(sql.startsWith('SELECT'))return [rules];
 return [{affectedRows:0}];
 }};
 expect(await refresh(pool)).toBe(0);
 expect(calls[2][1].slice(1)).toEqual([1,7,'Awaiting Decision']);
});
it('only uses approved legacy anchors on Applied records without a stage date',()=>{
 const c={stage_day:null,legacy_contact_anchor:base};
 expect(plan(c,20).state).toBe('Ghosted');
 expect(plan({...c,hiring_stage:'Submitted'},20).state).toBe('Needs review');
 expect(plan({...c,stage_day:shift(base,19)},20).state).toBe('Current');
});

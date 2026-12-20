import { describe, it, expect, vi } from 'vitest';
import { captureFeedback, protectFeedback, FEEDBACK_COUNTS } from '../../src/feedbackSnapshot.js';
import { protectSnapshot, createSnapshotSource, snapshotBusinessRead } from '../../src/demoSnapshot.js';
const totals = () => ({day:'2026-12-20',capturedAt:'2026-12-21T05:30:00Z',counts:Object.fromEntries(FEEDBACK_COUNTS.map((k,i)=>[k,i]))});
describe('public employer feedback snapshot',()=>{
 it('exports only allowlisted aggregate fields',()=>{
  const value=totals();value.email='PRIVATE';value.counts.notes='PRIVATE';
  const snapshot=protectSnapshot({capturedAt:value.capturedAt,contacts:[],reports:[],links:[],feedback:value});
  expect(snapshot.feedback).toEqual(totals());expect(JSON.stringify(snapshot)).not.toContain('PRIVATE');
 });
 it('rejects missing, negative, fractional or invalid totals instead of inventing zeroes',()=>{
  for(const invalid of [undefined,null,-1,1.5,'bad']){const value=totals();value.counts.received=invalid;expect(protectFeedback(value)).toBeNull();}
 });
 it('uses the Central date and database aggregation without selecting message details',async()=>{
  const execute=vi.fn(async()=>[[totals().counts]]);
  const result=await captureFeedback({execute},new Date('2026-12-21T05:30:00Z'));
  expect(result.day).toBe('2026-12-20');
  const [sql,params]=execute.mock.calls[0];expect(params).toEqual(Array(8).fill('2026-12-20'));
  expect(sql).toContain('COALESCE(SUM(');expect(sql).not.toMatch(/SELECT \*|evidence_url|employer,|email/);
  expect(sql).toContain("filed_at IS NULL OR result NOT IN ('Verified','Updated')");
 });
 it('keeps business snapshots usable when feedback is unavailable and returns no fake data',async()=>{
  const res={setHeader(){},json:vi.fn(),status:vi.fn().mockReturnThis()};
  await createSnapshotSource({pool:{},token:'test',capture:async()=>({contacts:[]}),feedback:async()=>{throw Error('PRIVATE')}})({headers:{authorization:'Bearer test'}},res);
  expect(res.json.mock.calls[0][0].feedback).toBeNull();
  snapshotBusinessRead({method:'GET',path:'/api/employer-feedback',demoSnapshot:{feedback:null}},res,vi.fn());
  expect(res.status).toHaveBeenCalledWith(503);expect(JSON.stringify(res.json.mock.calls)).not.toContain('PRIVATE');
 });
});

import {it,expect,vi} from 'vitest';
import {classify,safeLink,processFeedback,mountFeedback} from '../../employerFeedback.js';
import {groups} from '../../src/feedbackView.js';
const c={id:4,workflow_version:2,hiring_stage:'Applied',position_status:'Awaiting Decision'};
const e={role:'Tester',kind:'Rejected',id:4,version:2,day:'2026-01-02'};
it('requires one current match',()=>{
 expect(classify(e,[])).toBe('Unmatched Records');
 expect(classify(e,[c,c])).toBe('Multiple Matches');
 expect(classify(e,[c])).toBe('Updated');
 for(const change of [{workflow_version:3},{responded:'2026-01-03'},{position_status:'Hired'}])
  expect(classify(e,[{...c,...change}])).toBe('Needs review');
 expect(classify(e,[{...c,position_status:'Rejected'}])).toBe('Verified');
});
it('stops before a duplicate write',async()=>{
 const db={beginTransaction:vi.fn(),rollback:vi.fn(),execute:vi.fn().mockResolvedValue([[{event_id:1}]])};
 const result=await processFeedback(db,{...e,key:'test',employer:'Example',source:'ATS',reviewer:'Gabe',received:'2025-01-01T10:00:00Z',mailbox:'Gmail',url:'https://mail.google.com/'});
 expect(result.duplicate).toBe(true);
 expect(db.execute).toHaveBeenCalledTimes(1);
});
it('protects the feed and separates sample assessments from interviews',()=>{
 const get=vi.fn(),guard=vi.fn();
 mountFeedback({get},{},guard);
 expect(get.mock.calls[0][1]).toBe(guard);
 expect(safeLink('https://mail.google.com.example.org')).toBeNull();
 const sets=Object.fromEntries(groups({today:'2026-12-20',rows:[{day:'2026-12-20',kind:'Technical Assessment',result:'Updated',filed:true}]}));
 expect(sets['Interview invitations']).toHaveLength(0);
 expect(sets['Technical Assessment']).toHaveLength(1);
});

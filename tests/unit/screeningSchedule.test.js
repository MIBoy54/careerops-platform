import {it,expect} from 'vitest';
import {schedule} from '../../src/followUp.js';
for(const stage of ['AI / Automated Screening','Technical Assessment']){
 it(stage+' follows business days and ignores stale interview dates',()=>{
  const row={hiring_stage:stage,position_status:'Awaiting Decision',stage_day:'2026-12-18',interview_date:'2027-01-15'};
  const rules=[{stage,first_days:3,second_days:7,ghost_days:15}];
  expect(schedule(row,rules,'2026-12-18')).toMatchObject({due:'2026-12-23',limit:'2027-01-08'});
  expect(schedule({...row,follow_up_count:1},rules,'2026-12-23').due).toBe('2026-12-29');
  expect(schedule(row,rules,'2027-01-08').state).toBe('Ghosted');
 });
}

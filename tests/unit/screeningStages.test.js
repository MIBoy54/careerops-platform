import {it,expect} from 'vitest';
import {INTERVIEW_STAGES,contactStatusBucket,compatibilityStatusForCreate} from '../../src/contactWorkflow.js';
import {summarizeContacts,filterContacts} from '../../src/contactStatusView.js';

for(const stage of ['AI / Automated Screening','Technical Assessment']){
  it(stage+' stays distinct from interviews',()=>{
    const row={hiring_stage:stage,position_status:'Awaiting Decision'};
    expect(INTERVIEW_STAGES).not.toContain(stage);
    expect(contactStatusBucket(row)).toBe('awaitingDecision');
    expect(compatibilityStatusForCreate(row)).toBe('Awaiting decision');
    expect(summarizeContacts([row]).stage[stage]).toBe(1);
    expect(filterContacts([row],{stage,position:'all',reported:'all'})).toEqual([row]);
  });
}

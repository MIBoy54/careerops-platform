export const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;
const email = value => typeof value === 'string' && /^[^\s<>@,;\r\n]+@[^\s<>@,;\r\n]+\.[^\s<>@,;\r\n]+$/.test(value) && value.length <= 254;
export function validateMail(draft) {
 const errors = {};
 if (!['outlook','gmail'].includes(draft.provider)) errors.provider='Choose Outlook or Gmail.';
 if (!draft.company?.trim()) errors.company='Enter the company name.';
 if (!draft.role?.trim()) errors.role='Enter the position title.';
 if (!email(draft.to)) errors.to='Enter one valid recruiter or employer email address.';
 if (draft.recipientVerified !== true) errors.recipientVerified='Verify this address belongs to the intended recruiter or employer, rather than a job-board source.';
 if (!draft.subject?.trim() || draft.subject.length > 240 || /[\r\n]/.test(draft.subject)) errors.subject='Enter a subject of up to 240 characters on one line.';
 if (!draft.message?.trim() || draft.message.length > 20000) errors.message='Enter a message of up to 20,000 characters.';
 const files=Array.isArray(draft.attachments)?draft.attachments:[];
 if ((draft.attachmentRequired || /\b(attached|attachment|attachments|enclosed)\b/i.test(draft.message||'')) && !files.length) errors.attachments='Add the attachment referenced by this message.';
 if (files.length>5 || files.reduce((n,f)=>n+(f.size||0),0)>MAX_ATTACHMENT_BYTES) errors.attachments='Use up to five attachments totaling no more than 2 MB.';
 return errors;
}

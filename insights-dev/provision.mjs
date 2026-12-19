// Provision a new loopback-only DEV fixture, never an existing database.
import {execFileSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
const docker=(args,opts={})=>execFileSync('docker',args,{encoding:'utf8',...opts})
if(existsSync('.env.dev'))throw Error('Existing .env.dev preserved')
const random=()=>randomBytes(32).toString('hex')
const root=random(),password=random()
const id=docker(['run','-d','--name','careerops-insights-fixture','-p','127.0.0.1::3306','-e','MYSQL_ROOT_PASSWORD','mysql@sha256:a0225d1ea6631c8bc2385dc4c2faba17bbf1834ecf369e1659a9a382bd8d5dd7'],{env:{...process.env,MYSQL_ROOT_PASSWORD:root}}).trim()
const port=docker(['port',id,'3306/tcp']).trim().match(/^127\.0\.0\.1:(\d+)$/)[1]
for(let n=0;n<90;n++){
 if(docker(['logs',id],{stdio:['ignore','pipe','ignore']}).includes('MySQL init process done'))break
 await wait(1000)
}
await wait(3500)
const sql=['database/schema/001_initial_schema.sql','migrations/003_add_recruiter_tracker_fields.sql','migrations/004_follow_up.sql','migrations/005_legacy_contact_anchor.sql','migrations/005_screening_stages.sql','migrations/006_employer_feedback.sql','migrations/network_people.sql'].map(f=>readFileSync(f,'utf8')).join('\n')
docker(['exec','-i','-e','MYSQL_PWD',id,'mysql','-uroot'],{env:{...process.env,MYSQL_PWD:root},input:`CREATE DATABASE careerops_dev; USE careerops_dev;
${sql}
CREATE USER 'careerops_dev_app'@'%' IDENTIFIED BY '${password}';
GRANT SELECT,INSERT,UPDATE,DELETE ON \`careerops\\_dev\`.* TO 'careerops_dev_app'@'%';
INSERT INTO recruiter_tracker(company,role_level,recruiter_name,hiring_stage,position_status,date_contacted,entered_by,reported_to_unemployment)
VALUES ('Sample Health','QA Lead','Example Recruiter','Applied','Awaiting Decision',CURRENT_DATE,'Bruce','No'),('Example Labs','Test Engineer','Test Recruiter','Submitted','Awaiting Decision',CURRENT_DATE,'Bruce','No');
INSERT INTO network_people(directory,name,role,visible,notes) VALUES ('talent','Taylor Example','Quality Engineer',1,''),('recruiters','Alex Sample','Technical Recruiter',1,''),('talent','Private Example','Private role',0,'');
`})
writeFileSync('.env.dev',`APP_ENV=dev
DB_HOST=127.0.0.1
DB_PORT=${port}
DB_NAME=careerops_dev
DB_USER=careerops_dev_app
DB_PASSWORD=${password}
SESSION_SECRET=${random()}
SESSION_TREND_SOURCE_TIME_ZONE=America/Chicago
FOLLOW_UP_ENABLED=true
`,{flag:'wx',mode:0o600})
console.log('DEV fixture created')

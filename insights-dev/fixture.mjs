import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import dotenv from 'dotenv'
export function fixture(){
 const cfg=dotenv.parse(readFileSync(new URL('../.env.dev',import.meta.url)))
 const binding=execFileSync('docker',['port','careerops-insights-fixture','3306/tcp'],{encoding:'utf8'}).trim()
 if(cfg.DB_HOST!=='127.0.0.1'||binding!=='127.0.0.1:'+cfg.DB_PORT||cfg.DB_NAME!=='careerops_dev'||cfg.DB_USER!=='careerops_dev_app')throw Error('Start the dedicated local DEV fixture before integration')
 return cfg
}

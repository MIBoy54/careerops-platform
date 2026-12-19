process.env.APP_ENV='dev'
process.env.INSIGHTS_INTEGRATED='1'
await import('./server.mjs')

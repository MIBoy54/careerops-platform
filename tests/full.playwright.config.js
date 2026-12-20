import base from '../playwright.config.js'
export default {...base,testDir:'.',testMatch:['e2e/**/*.test.js','smoke/**/*.test.js','e2e/**/*.spec.js'],webServer:{...base.webServer,cwd:process.cwd()}}

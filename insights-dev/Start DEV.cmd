@echo off
cd /d "%~dp0.."
echo Open http://127.0.0.1:4187/ when the code appears below.
node insights-dev/server.mjs
pause

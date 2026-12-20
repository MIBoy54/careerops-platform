@echo off
cd /d "%~dp0.."
echo Open http://127.0.0.1:4187/ when the code appears below.
docker start careerops-insights-fixture || exit /b 1
node insights-dev/start.mjs
pause

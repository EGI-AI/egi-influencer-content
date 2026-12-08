@echo off
rem Daily NAS -> repo sync (Windows Task Scheduler). See README.md
cd /d "%~dp0.."
git pull -q --rebase origin main
node tools\sync-nas.mjs


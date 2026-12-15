@echo off
rem Daily NAS -> repo sync (Windows Task Scheduler). See README.md
cd /d "%~dp0.."
git pull -q --rebase origin main
node tools\sync-nas.mjs
rem 2026-12-09: phone images (NAS commerce team internal shoots) -> phone/
node tools\sync-phone.mjs
rem 2026-12-15: influencer cuts (NAS commerce team, brandazine) -> cuts/
node tools\sync-cuts.mjs

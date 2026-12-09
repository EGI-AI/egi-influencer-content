@echo off
rem Daily NAS -> repo sync (Windows Task Scheduler). See README.md
cd /d "%~dp0.."
git pull -q --rebase origin main
node tools\sync-nas.mjs
rem 2026-12-09: 핸드폰 이미지(NAS 커머스팀 내부촬영) -> phone/
node tools\sync-phone.mjs


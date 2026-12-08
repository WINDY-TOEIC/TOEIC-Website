@echo off
cd /d "%~dp0.."
echo Dang khoi dong may chu xem thu tai http://localhost:8765/shadowing/
echo Nhan Ctrl+C trong cua so nay khi muon tat.
start "" "http://localhost:8765/shadowing/"
python -m http.server 8765

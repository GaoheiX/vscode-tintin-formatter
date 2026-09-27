@echo off
echo --- COMMIT KESZITES --- 
for /f "delims=" %%a in ('powershell -Command "Get-Date -Format 'yyyy-MM-dd HH:mm'"') do set datetime=%%a

git add .
git commit -m "%datetime%"
git push
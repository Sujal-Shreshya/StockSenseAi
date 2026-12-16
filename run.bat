@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul || (echo Node.js 20.19+ or 22.12+ is required.& exit /b 1)
node -e "const v=process.versions.node.split('.').map(Number);process.exit((v[0]===20&&v[1]>=19)||(v[0]===22&&v[1]>=12)||v[0]>22?0:1)" >nul 2>nul || (echo Node.js 20.19+ or 22.12+ is required.& exit /b 1)
where npm >nul 2>nul || (echo npm is required.& exit /b 1)
if not exist server\.env copy server\.env.example server\.env >nul

where docker >nul 2>nul
if not errorlevel 1 docker compose up -d --wait mongo

if not exist node_modules call npm install || exit /b 1
echo.
echo StockSense AI starts at http://localhost:5173
echo If the API cannot connect, start MongoDB with: docker compose up -d --wait mongo
echo Or set your MongoDB Atlas URI in server\.env.
echo.
call npm run dev

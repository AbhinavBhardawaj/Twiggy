@echo off
rem Runs every model evaluation on this computer with a local Ollama model. No paid API is used.
rem Usage: scripts\model-evals.cmd [model]     default model: qwen3:0.6b
cd /d "%~dp0.."
set "GENIE_LOCAL_MODEL=%~1"
if "%GENIE_LOCAL_MODEL%"=="" set "GENIE_LOCAL_MODEL=qwen3:0.6b"
where ollama >nul 2>nul || (echo Ollama is not installed. Get it from ollama.com and run this again. & exit /b 1)
where node >nul 2>nul || (echo Node 22.13 or newer is not installed. & exit /b 1)
ollama show %GENIE_LOCAL_MODEL% >nul 2>nul || ollama pull %GENIE_LOCAL_MODEL% || exit /b 1
if not exist node_modules call npm install --ignore-scripts
echo.
echo 1/4 Checking for genuine inference
call npm run model:check || exit /b 1
echo.
echo 2/4 Rules and hybrid on the 40 supplied intents
call npm run compare
echo.
echo 3/4 Regression conversations with the model
call npm run conversations -- --model
echo.
echo 4/4 Guardrail ablation with the model
call npm run ablation -- --model
echo.
echo Done. Results are in docs\comparison.json, docs\model-results.json,
echo docs\conversations-model.json and docs\ablation-model.json.

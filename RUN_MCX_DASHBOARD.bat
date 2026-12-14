@echo off
title MCX DataEdge - Official Indian MCX Bhavcopy Terminal
echo ============================================================
echo   MCX DataEdge - Starting Official Indian MCX Terminal
echo ============================================================
python -m pip install -q -r "%~dp0python_backend\requirements.txt"
python "%~dp0python_backend\mcx_server.py"
pause

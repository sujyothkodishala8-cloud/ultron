@echo off
title ULTRON
cd /d "%~dp0"
python serve.py
if errorlevel 1 pause

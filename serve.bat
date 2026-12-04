@echo off
rem Starts the dashboard locally and opens it in the browser.
rem   serve.bat                  -> http://localhost:8080
rem   serve.bat 8081             -> another port
rem   serve.bat 8080 --no-browser
setlocal
cd /d "%~dp0"

rem Prefer the "py" launcher: a bare "python" may be the Microsoft Store stub.
where py >nul 2>nul && goto run_py
where python >nul 2>nul && goto run_python

echo Python 3 is needed to run the local server: https://www.python.org/downloads/
exit /b 1

:run_py
py -3 tools\serve.py %*
exit /b %errorlevel%

:run_python
python tools\serve.py %*
exit /b %errorlevel%

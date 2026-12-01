@echo off
title Ativar Agendador Automático GChat - Magalog PCP
cd /d "%~dp0"
set "VBS_PATH=%~dp0scripts\rodar_agendador_gchat_oculto.vbs"

echo Registrando tarefa silenciosa no Agendador de Tarefas do Windows (a cada 1 minuto)...
schtasks /create /f /sc minute /mo 1 /tn "Magalog_PCP_GChat_Agendador" /tr "wscript.exe \"%VBS_PATH%\""

if %ERRORLEVEL% EQU 0 (
  echo.
  echo [SUCESSO] Agendador ativado! Ele verifica os horarios configurados no site a cada 1 minuto em segundo plano.
) else (
  echo.
  echo [ERRO] Nao foi possivel registrar no Agendador de Tarefas. Tente executar como Administrador.
)
pause

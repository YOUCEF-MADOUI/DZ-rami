@echo off
rem Crée la clé de signature Android de DZ-rami (une seule fois).
rem Les mots de passe sont tapés ici, ils ne sont enregistrés nulle part ailleurs.
set KEYSTORE=%USERPROFILE%\dz-rami-release.jks
if exist "%KEYSTORE%" (
  echo La clé existe déjà : %KEYSTORE%
  exit /b 0
)
set KEYTOOL=%USERPROFILE%\.jdks\jdk-21.0.13.1+2\bin\keytool.exe
if not exist "%KEYTOOL%" set KEYTOOL=keytool
echo.
echo Choisis un mot de passe d'au moins 6 caracteres et note-le en lieu sur.
echo Sans lui (ni ce fichier), tu ne pourras plus publier de mise a jour de l'app.
echo.
"%KEYTOOL%" -genkeypair -v -keystore "%KEYSTORE%" -alias dz-rami -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=DZ-rami, O=Livereon, C=DZ"
echo.
if exist "%KEYSTORE%" (echo Cle creee : %KEYSTORE%) else (echo Echec : aucune cle creee.)

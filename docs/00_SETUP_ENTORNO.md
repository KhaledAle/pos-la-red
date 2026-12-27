# Guía de Prerrequisitos e Instalación del Entorno (Fases 0–3)

Antes de abrir **GitHub Copilot (Agent Mode)** en Visual Studio Code, verifica que tu PC de desarrollo cuente con las siguientes herramientas instaladas.

---

## 1. Diagnóstico de tu PostgreSQL actual (`EDB Postgres` en `localhost:8080`)

La pantalla que te aparece en `localhost:8080` (**EDB Postgres — "Server is up and running."**) es una excelente noticia: **ya tienes PostgreSQL instalado y corriendo en Windows** (la distribución oficial de EnterpriseDB). El puerto `8080` es solo la página de estado web de EDB; el motor real de base de datos corre normalmente en el puerto **`5432`**.

### Cómo verificar tu PostgreSQL y crear la base de datos `lared_pos`
Abre **PowerShell** (o la terminal integrada de VS Code) y ejecuta:

```powershell
# 1. Verificar si psql está en el PATH y ver versión
psql --version

# 2. Ver si el servicio de PostgreSQL está corriendo en Windows
Get-Service -Name "*postgres*"
```

> **Si `psql` no se reconoce:** agrégalo a las Variables de Entorno de Windows (`Path`), normalmente ubicado en `C:\Program Files\PostgreSQL\16\bin` (o la versión que tengas: `15`, `16`, `17`), y reinicia VS Code.

### Crear la base de datos del proyecto
Puedes hacerlo desde **pgAdmin 4** (que viene instalado con EDB Postgres) o desde PowerShell:

```powershell
# Conectarte con tu usuario postgres (te pedirá la contraseña que pusiste al instalarlo)
psql -U postgres -h localhost -p 5432

# Dentro de psql, crear la base de datos:
CREATE DATABASE lared_pos;
\q
```

Tu cadena de conexión en el archivo `.env` quedará así:
```env
DATABASE_URL="postgresql://postgres:TU_CONTRASENA@localhost:5432/lared_pos?schema=public"
```

---

## 2. Herramientas obligatorias para que Copilot trabaje sin trabas

| Herramienta | Versión Recomendada | Verificación en Terminal |
| :--- | :--- | :--- |
| **Node.js (LTS)** | `v20.x` o `v22.x` LTS | `node -v` |
| **pnpm** *(gestor de paquetes para monorepo)* | `12.30.1` (fijado en `package.json`) | `corepack enable` → `corepack prepare pnpm@12.30.1 --activate` → `pnpm -v` |
| **Git** | Última estable | `git -v` |
| **PostgreSQL (EDB)** | `15 / 16 / 17` *(ya lo tienes)* | `psql --version` |
| **Visual Studio Code** | Última estable | — |

### Extensiones recomendadas en VS Code
1. **GitHub Copilot** y **GitHub Copilot Chat** (activar *Agent Mode*).
2. **Prisma** (`Prisma.prisma`) — resaltado y validación de `schema.prisma`.
3. **Tailwind CSS IntelliSense** (`bradlc.vscode-tailwindcss`).
4. **ESLint** (`dbaeumer.vscode-eslint`) y **Prettier** (`esbenp.prettier-vscode`).

---

## 3. Obtener y ejecutar el proyecto

El repositorio ya contiene la estructura del monorepo, la especificación, el CSV maestro y el logo. No es necesario crear una carpeta vacía ni copiar los archivos manualmente.

```powershell
git clone https://github.com/KhaledAle/pos-la-red.git
Set-Location pos-la-red
pnpm install
Copy-Item .env.example .env
```

Edita `.env` con la conexión a tu PostgreSQL local y un `JWT_SECRET` aleatorio. Luego sigue los pasos y comandos de [`README.md`](../README.md) para validar Prisma, crear las tablas, cargar el seed e iniciar la aplicación. No subas `.env` a GitHub.

Para conectar el KDS desde un teléfono en la misma red Wi-Fi, inicia `pnpm dev` en la PC y usa **Conectar Cocina (QR)** desde Caja. Para el instalador Windows x64, prepara/migra la base y ejecuta `pnpm build:exe`; el resultado queda en `apps/desktop/release/`. PostgreSQL se instala y administra por separado.

Al usar el instalador, crea `%APPDATA%\@lared\desktop\.env` con `DATABASE_URL` y `JWT_SECRET`; no copies el archivo `.env` del repositorio a GitHub ni al instalador. Para respaldos, instala `pg_dump` o establece `PG_DUMP_PATH` y configura la carpeta de respaldo desde el POS. Si la carpeta está en Google Drive, debe estar sincronizada localmente por Google Drive for Desktop.

La guía de uso, puertos y alcance implementado de las Fases 1, 2 y 3 está en [`README.md`](../README.md) y [`apps/desktop/README.md`](../apps/desktop/README.md).
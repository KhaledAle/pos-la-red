# Guía de Prerrequisitos e Instalación del Entorno (Fase 0)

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
| **pnpm** *(gestor de paquetes para monorepo)* | `v9.x` o `v10.x` | `npm install -g pnpm` → `pnpm -v` |
| **Git** | Última estable | `git -v` |
| **PostgreSQL (EDB)** | `15 / 16 / 17` *(ya lo tienes)* | `psql --version` |
| **Visual Studio Code** | Última estable | — |

### Extensiones recomendadas en VS Code
1. **GitHub Copilot** y **GitHub Copilot Chat** (activar *Agent Mode*).
2. **Prisma** (`Prisma.prisma`) — resaltado y validación de `schema.prisma`.
3. **Tailwind CSS IntelliSense** (`bradlc.vscode-tailwindcss`).
4. **ESLint** (`dbaeumer.vscode-eslint`) y **Prettier** (`esbenp.prettier-vscode`).

---

## 3. Estructura inicial que debes crear antes del primer prompt

1. Crea una carpeta vacía en tu PC, por ejemplo: `C:\Proyectos\pos-la-red`.
2. Ábrela en **Visual Studio Code**.
3. Coloca dentro de esa carpeta los archivos de este paquete respetando sus rutas exactas:
   * `.github/copilot-instructions.md`
   * `docs/00_SETUP_ENTORNO.md`
   * `docs/01_ARCHITECTURE.md`
   * `docs/02_SCHEMA_PRISMA.md`
   * `docs/03_SPEC_FASE1_CORE.md`
   * `prisma/data/Productos_Marisqueria_La_Red_Seed_v2.csv` *(el CSV maestro ya corregido)*
   * `assets/logo-la-red.jpeg` *(el logo oficial de Marisquería La Red)*
4. Inicializa Git:
   ```powershell
   git init
   ```
5. Abre **GitHub Copilot Chat** en **Agent Mode** y ejecuta los prompts sugeridos al final de `docs/03_SPEC_FASE1_CORE.md` uno por uno.
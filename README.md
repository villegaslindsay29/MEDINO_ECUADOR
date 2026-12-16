# MEDIINFO

Plataforma educativa de salud para Ecuador con catálogo centralizado, mapa interactivo de las 24 provincias, administración protegida y orientación mediante ALBA, un asistente conectado a Google Gemini.

## Tecnologías

- Frontend: HTML, CSS, JavaScript y Leaflet.
- Backend: Node.js, Express y TypeScript.
- Base de datos y autenticación: Supabase/PostgreSQL.
- Inteligencia artificial: Google Gemini.
- Datos geográficos: geoBoundaries, licencia CC0.

## Estructura del proyecto

- `frontend/`: única carpeta de la interfaz; aquí se editan HTML, CSS, JavaScript e imágenes.
- `backend/src/`: código del servidor y de las APIs.
- `backend/dist/`: servidor compilado, generado automáticamente por TypeScript.
- `api/index.js` y `vercel.json`: entrada de la API y configuración de despliegue en Vercel, ambas en la raíz.

La compilación del backend no copia ni genera otra carpeta de frontend. Tanto el servidor local como Vercel utilizan `frontend/` desde la raíz del proyecto. En Vercel, configura **Root Directory en la raíz**, no en `backend/`.

## Configuración

1. Instala las dependencias del backend:

   ```powershell
   cd backend
   npm install
   ```

2. Configura `backend/.env` usando `.env.example` como referencia:

   ```env
   GEMINI_API_KEY=tu_clave
   GEMINI_MODEL=gemini-3.5-flash-lite
   PORT=3000
   ALLOWED_ORIGIN=http://localhost:3000
   SUPABASE_URL=https://tu-proyecto.supabase.co
   SUPABASE_PUBLISHABLE_KEY=tu_clave_publicable
   DATABASE_URL=postgresql://postgres:tu_clave@db.tu-proyecto.supabase.co:5432/postgres
   ADMIN_EMAIL=administrador@ejemplo.com
   ```

3. Crea o actualiza el esquema de Supabase:

   ```powershell
   npm run db:migrate
   ```

4. Inicia el proyecto:

   ```powershell
   npm run dev
   ```

5. Abre `http://localhost:3000`.

## Funciones

- Catálogo consultado directamente desde Supabase.
- Búsqueda por enfermedad, categoría o síntoma.
- Fichas con síntomas, prevención, alertas, fuentes y provincias.
- ALBA responde con orientación, acciones, alertas y preguntas rápidas.
- ALBA propone enfermedades relevantes que todavía no están registradas y permite investigar la opción elegida.
- ALBA orienta sobre temas de salud sin una lista cerrada; una conversación normal no crea fichas. Una selección explícita puede proponer una ficha validada y no publicada, pendiente de revisión administrativa.
- Mapa interactivo con filtros y referencias para las 24 provincias.
- Administración protegida con Supabase Auth.
- Creación, edición y eliminación real de enfermedades.
- Interfaz adaptable, navegación por teclado y reducción de movimiento.

## Acceso administrativo

El correo permitido se define en `ADMIN_EMAIL`. En la primera visita a `admin.html`, usa **Crear acceso por primera vez** y confirma el mensaje enviado por Supabase. Después podrás iniciar sesión desde el mismo panel.

## Seguridad y alcance

### Directorio de hospitales

`frontend/hospitales.html` consulta `/api/hospitals`, que lee `public.hospitales` en PostgreSQL. Si falla o tarda más de 10 segundos, usa la instantánea local como respaldo. Los datos proceden de [Permisos de Funcionamiento de ACESS](https://www.datosabiertos.gob.ec/dataset/permisos-de-funcionamiento), bajo **CC BY 4.0** según los metadatos oficiales de 2026. Consulta: 19/11/2026; actualización del conjunto: 09/11/2026. Incluye 22 archivos mensuales de enero de 2025 a octubre de 2026, 917 unicódigos de tipología hospitalaria (incluidos hospitales del día), en 24 provincias. No es un censo completo ni verifica operación actual.

Para regenerar el archivo: `python scripts/import-hospitals.py` (Python 3, sin dependencias). El importador valida columnas, categorías y fechas; reconoce UTF-8/Windows-1252, fechas de texto y seriales Excel, conserva el registro de emisión más reciente por unicódigo y guarda las URL y SHA-256 de los archivos fuente en `frontend/data/hospitales.json`. Si el nombre comercial está vacío usa la razón social y lo identifica en el detalle. No se importa RUC; los permisos y fechas se conservan para trazabilidad interna, sin mostrarlos en las fichas.

Desde la raíz del repositorio, `npm run hospitals:db:check` valida el archivo y la conexión sin escrituras; `npm run hospitals:db:import` aplica exclusivamente `backend/supabase/hospitales.sql` y la importación en una transacción. Usa `DATABASE_URL` del entorno o de `backend/.env`, sin exponerla al navegador. No ejecuta el esquema general ni altera enfermedades. Deduplica por `id` (unicódigo ACESS), no elimina registros existentes ni reemplaza una emisión más nueva por una antigua. `public.hospitales_procedencia` conserva licencia, URL, fechas, recursos y SHA-256.

La API expone únicamente nombre, tipo, institución, sector y localidad con su identificador y origen del nombre. RLS y privilegios de columnas permiten lectura pública de esos campos, pero no escritura ni acceso directo a permisos y procedencia interna. Las actualizaciones se realizan con la conexión privilegiada del importador; no se añade un editor de hospitales ni un endpoint de escritura.

La clasificación público/privado procede de `CATEGORIA`, la institución de `INSTITUCION` y la localidad de `CANTON` (no necesariamente una ciudad). Quito se muestra con su nombre corto para el cantón Distrito Metropolitano de Quito. No se infieren direcciones, teléfonos, servicios ni atención gratuita. Los enlaces a mapas son búsquedas por nombre/cantón, no coordenadas verificadas. Los filtros operan sobre todos los registros; la presentación carga 60 resultados por vez en orden alfabético español, conservando las agrupaciones por cantón/provincia. No se realizan llamadas al proveedor de IA para este directorio.

### Alcance de ALBA y fallos del proveedor

ALBA permite consultas educativas de salud, bienestar, estrés, síntomas y enfermedades sin exigir pertenencia a una lista. Ante términos ambiguos pide aclaraciones; la falta de evidencia local no impide dar información médica general ni prueba ausencia en Ecuador. No inventa datos epidemiológicos locales y las emergencias tienen prioridad.

ALBA puede proponer cualquier enfermedad real, frecuente o rara, sin lista editorial de nombres. Responder o sugerir una enfermedad no autoriza guardarla: se requiere una petición explícita (pulsar una sugerencia o escribir «agrega …»), coincidencia del nombre y validación de campos y fuentes. La ficha se publica de inmediato con la etiqueta «Generada por ALBA · Pendiente de revisión» y queda sujeta a verificación administrativa; una ficha existente nunca se sobrescribe ni se republica por una conversación. Se exigen al menos tres fuentes HTTPS de dominios sanitarios confiables; eso no confirma que cada publicación exista o respalde el contenido, por lo que la revisión humana sigue siendo necesaria.

Para la revisión posterior de enfermedades vectoriales y tuberculosis pueden usarse como referencia la [Gaceta vectorial MSP, SE 44 de 2026](https://www.salud.gob.ec/wp-content/uploads/2026/11/ETV_Gaceta_44.pdf) y las [Gacetas de tuberculosis del MSP](https://www.salud.gob.ec/gacetas-tuberculosis-2026). Estas referencias no avalan automáticamente lo generado por ALBA ni describen brotes en tiempo real.

Las peticiones a Gemini tienen como máximo dos intentos por generación y un presupuesto compartido de tiempo (28 segundos para la respuesta y hasta 7 segundos para investigación opcional). Se reintentan fallos temporales y respuestas inválidas antes de procesar o guardar datos; no se reintentan escrituras ni errores de credenciales/configuración. El cliente ofrece reintentar la consulta sin duplicar el mensaje del usuario. Vercel se configura con una duración máxima de 60 segundos. Los tiempos de PostgreSQL también influyen en la duración total y no quedan cubiertos por el presupuesto del proveedor.

Pruebas sin llamadas reales a Gemini ni escrituras en Supabase: `npm run test:assistant` y `npm run test:hospitals`. Para confirmar la causa de un fallo anterior en producción se necesitan los registros de Vercel: no basta con que la clave aparezca configurada.

- Las claves de Gemini, PostgreSQL y demás secretos permanecen en el backend.
- `backend/.env` está excluido de GitHub.
- Las consultas y datos se validan antes de llegar a Gemini o PostgreSQL.
- Las rutas administrativas verifican el token y el correo autorizado.
- Las enfermedades generadas por ALBA se identifican como pendientes de revisión.
- El mapa presenta zonas educativas, no casos ni brotes actuales.
- ALBA no diagnostica ni prescribe medicamentos.
- Ante una emergencia se debe llamar al ECU 911.

## Comandos de verificación

```powershell
npm run typecheck
npm run build
```

## Despliegue en Vercel

El proyecto se publica como un solo sitio: el frontend (`frontend/`) se sirve como estático y la API de Express se ejecuta como función serverless (`api/index.js`, que usa `backend/dist/app.js`).

1. Importa el repositorio en Vercel y deja el **Root Directory en la raíz** del proyecto (no en `backend/`). El `vercel.json` ya define `buildCommand`, `outputDirectory` y el rewrite de `/api/*`.
2. En **Settings → Environment Variables** agrega:
   - `GEMINI_API_KEY`
   - `GEMINI_MODEL`
   - `SUPABASE_URL`
   - `SUPABASE_PUBLISHABLE_KEY`
   - `DATABASE_URL` (**usa la cadena del pooler de Supabase**, puerto `6543`, porque el puerto directo agota conexiones en serverless)
   - `ADMIN_EMAIL`
   - `ALLOWED_ORIGIN` (tu dominio de Vercel, por ejemplo `https://tu-proyecto.vercel.app`)
3. Deploy: las rutas `/api/*` las atiende la función serverless y el resto son archivos estáticos.

> En Vercel **no** se usa `backend/.env`; las variables se configuran en el panel. Para desarrollo local, copia `backend/.env.example` a `backend/.env`.

# Delicias Erika — Sistema de Gestión para Cafetería (iOS, Android y Web)

Aplicación web progresiva (**PWA**) de doble interfaz con sincronización en **tiempo real** (Server-Sent Events) para la cafetería **Delicias Erika**.

Incluye dos apps independientes que pueden instalarse como ícono en **iPhone (iOS)**, **Android** y **laptop**:

1. **App del Cliente (`/cliente`)**
   - **Cuentas propias de clientes**: registro e inicio de sesión con **usuario**, **correo electrónico** y **contraseña** (con contraseñas cifradas con `scrypt`).
   - **Inicio de sesión con Google** (opcional, vía Google Identity Services): permite entrar con un clic con su cuenta de Google verificada o directamente con correo/usuario y contraseña.
   - **Privacidad total por cliente**: cada cliente solo ve **sus propios pedidos, notificaciones y tickets**.
   - Menú digital con fotografías, categorías, búsqueda y disponibilidad real conectada al inventario.
   - Carrito con notas por producto, perfil guardado (teléfono, dirección y referencias) y seguimiento en tiempo real.

2. **App de Administrador (`/admin`)**
   - **Acceso seguro con usuario y contraseña** (cifrada con `scrypt` + protección contra fuerza bruta).
   - **Cambio de contraseña y cuenta** dentro de **Configuración → Seguridad de administrador** (al cambiarla se cierran automáticamente las demás sesiones abiertas).
   - **Pedidos en vivo**, **Punto de venta (POS)**, **Inventario y menú**, **Compras / Surtido**, **Tickets y corte del día**, y lista de **Clientes registrados**.
   - **Configuración** de datos del negocio, pie de ticket, costo de envío sugerido y **Google Client ID**.

---

## Cómo ejecutarlo localmente

Instala dependencias (solo `pg` para PostgreSQL) y arranca el servidor:

```bash
npm install
npm start
```

Luego abre en tu navegador:
- Portal principal: `http://localhost:3000/`
- App del Cliente: `http://localhost:3000/cliente`
- App de Administrador: `http://localhost:3000/admin` (usuario inicial: `admin`, contraseña inicial: `1234` si no defines `ADMIN_PASSWORD` — **cámbiala apenas entres**).

---

## Persistencia permanente en Render (Menú, Contraseña, Clientes y Pedidos)

En el plan gratuito de Render el disco local se borra cada vez que el servidor duerme (~15 min sin visitas), se reinicia o se vuelve a desplegar. Para que **todos los cambios del menú, precios, stock, contraseña de administrador, clientes y pedidos se queden guardados permanentemente**, conecta una base de datos **PostgreSQL** mediante la variable `DATABASE_URL`:

1. Crea una base de datos PostgreSQL gratuita permanente (por ejemplo en [Neon](https://neon.tech/) o [Supabase](https://supabase.com/), o usa Render PostgreSQL).
2. Copia la cadena de conexión (`postgres://...`).
3. En tu servicio de **Render → Environment**, agrega:
   - `DATABASE_URL` = tu URL de PostgreSQL (`postgres://...`).
4. Redespliega el servicio.
5. Entra a **Admin → Configuración**: verás el indicador verde **`PostgreSQL permanente`**. Desde ese momento todo cambio que haga el administrador quedará guardado permanentemente (incluso si Render duerme o redespliega).

> **Nota**: El servidor crea la tabla `app_state` automáticamente al iniciar, espera a que cada cambio quede confirmado en PostgreSQL antes de responder y **no** sobrescribe tu contraseña personalizada aunque exista `ADMIN_PASSWORD` en Render.

---

## Variables de entorno recomendadas en Render

En tu servicio de **Render → Environment**, puedes configurar:

| Variable | Uso | Obligatoria |
|---|---|---|
| `PORT` | Render la asigna automáticamente | Automática |
| `DATABASE_URL` | URL de PostgreSQL para guardar menú, contraseña, cuentas, pedidos y tickets **permanentemente** | **Recomendada (obligatoria en Render)** |
| `ADMIN_USER` | Usuario inicial del administrador (por defecto `admin`) | Opcional |
| `ADMIN_EMAIL` | Correo inicial del administrador | Opcional |
| `ADMIN_PASSWORD` | Contraseña inicial segura del administrador (solo se usa la **primera vez** si la base de datos aún no tiene cuenta admin) | Opcional |
| `GOOGLE_CLIENT_ID` | ID de cliente OAuth de Google para activar **"Continuar con Google"** en clientes | Opcional |
| `DATA_DIR` | Alternativa si no usas PostgreSQL: carpeta de un **Persistent Disk** en Render (ej. `/var/data`) | Opcional |

---

## Cómo activar "Continuar con Google"

1. Entra a [Google Cloud Console](https://console.cloud.google.com/) y crea o selecciona un proyecto.
2. Ve a **APIs y servicios → Pantalla de consentimiento de OAuth** (tipo **Externo**), llena nombre de la app (**Delicias Erika**) y tu correo.
3. Ve a **Credenciales → Crear credenciales → ID de cliente de OAuth**.
4. Tipo de aplicación: **Aplicación web**.
5. En **Orígenes autorizados de JavaScript**, agrega la URL de tu app en Render, por ejemplo:
   - `https://tu-app.onrender.com`
   - (Opcional para pruebas locales: `http://localhost:3000`)
6. Copia el **ID de cliente** (`xxxx.apps.googleusercontent.com`) y pégalo en:
   - **Render → Environment → `GOOGLE_CLIENT_ID`**, *o bien*
   - Dentro de tu panel **Admin → Configuración → Google Client ID**.

---

## Estructura del proyecto

```
delicias-erika/
├── package.json
├── auth.js                # Hash scrypt, tokens, cookies, rate limiting y verificación Google JWKS
├── db.js                  # Persistencia JSON, migración automática y sesiones
├── server.js              # Servidor HTTP, API REST, auth y SSE filtrado por rol/usuario
└── public/
    ├── index.html         # Portal de bienvenida
    ├── cliente.html       # App del Cliente (cuentas, Google Auth, menú, pedidos y perfil)
    ├── admin.html         # App de Administrador (login seguro, POS, clientes y seguridad)
    ├── sw.js              # Service Worker (v2)
    ├── css/styles.css
    ├── js/
    │   ├── utils.js
    │   ├── cliente.js
    │   └── admin.js
    └── assets/
```

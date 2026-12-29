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

No requiere instalar dependencias externas (usa Node.js 18+ nativo):

```bash
npm start
```

Luego abre en tu navegador:
- Portal principal: `http://localhost:3000/`
- App del Cliente: `http://localhost:3000/cliente`
- App de Administrador: `http://localhost:3000/admin` (usuario inicial: `admin`, contraseña inicial: `1234` si no defines `ADMIN_PASSWORD` — **cámbiala apenas entres**).

---

## Variables de entorno recomendadas en Render

En tu servicio de **Render → Environment**, puedes configurar:

| Variable | Uso | Obligatoria |
|---|---|---|
| `PORT` | Render la asigna automáticamente | Automática |
| `ADMIN_USER` | Usuario inicial del administrador (por defecto `admin`) | Opcional |
| `ADMIN_EMAIL` | Correo inicial del administrador | Opcional |
| `ADMIN_PASSWORD` | Contraseña inicial segura del administrador (se aplica al crear la base de datos por primera vez) | Recomendada |
| `GOOGLE_CLIENT_ID` | ID de cliente OAuth de Google para activar **"Continuar con Google"** en clientes | Opcional |
| `DATA_DIR` | Carpeta donde se guarda `db.json` (ej. `/var/data` si usas un **Persistent Disk** en Render para que las cuentas y contraseñas no se borren al redesplegar) | Recomendada |

> **Importante sobre Render (plan gratuito)**: Si no usas un **Persistent Disk** (con `DATA_DIR`), el archivo `data/db.json` se reinicia cada vez que Render vuelve a desplegar o duerme el servidor. Si tienes usuarios reales y cambias la contraseña, define `ADMIN_PASSWORD` en Render y/o monta un Persistent Disk en `/var/data` con `DATA_DIR=/var/data`.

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

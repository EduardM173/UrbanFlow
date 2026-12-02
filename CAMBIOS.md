# Arreglos visuales - Administración (según mockup)

Copiar estos archivos sobre el proyecto (misma ruta) y reiniciar `npm run dev` o reconstruir (`npm run build`):

- apps/web/src/admin.tsx        (NUEVO)  pantallas de administración
- apps/web/src/admin.css        (NUEVO)  estilos del mockup
- apps/web/src/main.tsx         menú lateral admin, rutas, barra superior
- tests/browser.py              título esperado del admin

Rutas nuevas: /admin/usuarios (inicio del admin), /admin/roles, /admin/organizaciones, /admin/configuracion.
No se tocó backend ni base de datos. `operations.tsx` queda igual (su componente Admin antiguo ya no se usa).

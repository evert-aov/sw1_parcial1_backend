# 08 — Pruebas y operación

[Volver al índice](README.md)

## Verificación local

```sh
npm test -- --runInBand
npm run build
```

Jest ejecuta specs junto al código, con transformación SWC según la configuración del proyecto.
Para una investigación focalizada se puede pasar una ruta de spec; antes de entregar código,
ejecutar la suite vigente completa. `npm run test:e2e` utiliza su configuración separada.
No presentar pruebas unitarias con dobles como validación de carga o de servicios externos.

| Cambio | Verificación relevante |
| --- | --- |
| DTO/AST | DTO anidados, referencias, IDs, multiplicidades y consumidores. |
| Propuestas | Revisión obsoleta, duplicados, recibo SQL, conflicto y reintento de confirmación. |
| Puente IA | Token obligatorio, timeout, errores sanitizados y bytes privados. |
| Permisos | Propietario, editor, observador y usuario ajeno al proyecto. |
| XMI/código | Compatibilidad del grafo y contenido de archivos generados. |

## Arranque coordinado

1. Preparar PostgreSQL y el esquema del backend.
2. Preparar MongoDB con la autenticación de `ia/.env`.
3. Iniciar FastAPI siguiendo su guía; verificar `/health`.
4. Iniciar NestJS y comprobar `/api/docs` y una ruta autenticada.
5. Iniciar Angular y abrir un diagrama accesible.

El catálogo cloud indica configuración disponible; no prueba por sí mismo credenciales,
cuotas ni respuesta efectiva de un modelo. Una prueba real de inferencia debe ser explícita,
acotada y no volcar secretos en consola o documentación.

## Recuperación del chat

Si FastAPI no está disponible, el puente responde con error acotado. El frontend debe conservar
un estado de error y permitir recuperación, sin reintentos inmediatos infinitos.
Si una propuesta falla después del commit SQL, revisar el recibo antes de cualquier corrección
manual; repetir la misma aplicación permite completar la confirmación pendiente.

Las migraciones y cambios de configuración no se aplican por leer esta guía. Reiniciar los
procesos afectados después de modificar sus entornos. No activar `synchronize` en producción
para ocultar una migración ausente, ni borrar historiales para resolver discrepancias de contrato.

## Entrega

Informar comandos ejecutados, resultados y limitaciones reales; no reutilizar conteos históricos.
Documentar métodos implementados en español y conservar identificadores de código en inglés.
Revisar enlaces relativos, configuración de ejemplo sin secretos y documentación del consumidor
cuando cambie una frontera. Eliminar directorios vacíos solo cuando sean resultado de la reorganización.

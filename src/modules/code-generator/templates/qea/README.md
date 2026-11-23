# Plantilla oficial QEA

`eabase.qea` se extrajo sin modificar de `EABase.qea` en el archivo oficial
[eabase-1558-qea.zip](https://sparxsystems.org/bin/eabase-1558-qea.zip).
Página de distribución: https://sparxsystems.com/resources/repositories/.
Descarga: 2 de noviembre de 2026. Esquema 1558; propiedad de estándar CASE.

SHA-256 del QEA:
`12e5395ccee5b2c5810d0c8fb1d6c810ca57f59b5f7329849f7d2c9af86db4aa`.

La plantilla incluye una raíz Model y tablas de referencia; no contiene datos del
usuario. Cada exportación carga una copia en memoria. Nunca se modifica este archivo
ni se utiliza `docs/parcial.qea` como plantilla. Nest copia el binario a `dist` mediante
su configuración de assets. No requiere descarga ni EA instalado en ejecución.

# Encargo 2: aligerar /grabar/[token]

Objetivo: que la ruta /grabar/[token] cargue <= 70 KB de JS gzip (First Load), hoy ~108.8 KB.

Ideas (elige las que funcionen y mide cada una):
- Convertir en Server Components todo lo que no necesite interactividad; dejar "use client" solo en la isla de grabación.
- Carga diferida (next/dynamic o import()) de lo que no se usa al abrir: subida a R2, idb-keyval, utilidades pesadas.
- Quitar dependencias grandes del cliente o cambiarlas por APIs nativas (MediaRecorder, fetch, IndexedDB).
- Revisar con next build qué módulos pesan.
- Si el runtime base de Next+React por sí solo ya supera 70 KB, documentarlo con cifras y dejar la ruta lo más cerca posible.

Reglas: no deploy, no push, no secretos (solo el .env.local falso), no pkill. Mantén el diseño estilo Apple y la funcionalidad igual.

Al terminar: typecheck, lint, build, Vitest y Playwright deben seguir pasando. Un commit por cambio.
Informe: agrega una sección "Encargo 2" al final de informe/INFORME_ANTIGRAVITY.md con el tamaño antes/después de cada ruta y qué cambiaste.

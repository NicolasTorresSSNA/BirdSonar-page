# CLAUDE.md — Proyecto Capstone "BirdSonar" (SIC 2026 IA, equipo Las Cotorras)

## Contexto
- Curso: Samsung Innovation Campus (SIC) 2026, módulo de IA. Proyecto final tipo PJ5 (ámbito medioambiental), metodología CRISP-DM, con transfer learning (Cap. 12).
- Equipo "Las Cotorras": Nicolás Torres (líder), Pablo Rojas y Noemi Calabuig (Laura Díaz dejó el curso; equipo de 3 desde el 19 nov). Pablo: lista Chile/equivalencias (01b) y notebook de sintéticos; Noemi: el resto del cierre (web, textos, créditos, PPT).
- Idioma de trabajo: español (Chile). Respuestas directas, prosa por sobre listas, con fuentes confiables cuando haya investigación.

## Fechas clave
- Jue 29 oct 2026: entrega de la descripción del PJ5 al profesor (3–5 frases).
- 17 nov – 3 dic: clases/desarrollo del capstone.
- 3 dic: presentación final de 7 minutos.
- Antes: presentación de 2 minutos de la idea (guion ya redactado en el chat).
- Entregables: Plan de Acción (plantilla del curso: Objetivo, Resumen, Método, Datos, luego WBS y siguientes).

## Proyecto: BirdSonar
- Objetivo: identificar especies de aves a partir de grabaciones de su canto, para apoyar la toma de fotografías y que sea accesible a cualquier persona; potencialmente útil para monitorear biodiversidad y detectar especies invasoras.
- Método previsto: audio -> espectrogramas mel -> CNN con transfer learning (MobileNet/EfficientNet) -> prototipo en Gradio.
- Decisión clave de rigor: separar train/val/test POR GRABACIÓN (no por recorte) para evitar fuga de datos.
- Alcance: 10–15 especies chilenas; la cotorra argentina (Myiopsitta monachus) sirve como ejemplo de especie introducida.
- Datos: Xeno-canto (xeno-canto.org). API v3 `https://xeno-canto.org/api/3/recordings`, requiere API key desde el 10-oct-2025 (se obtiene en xeno-canto.org/account). Paquete Python opcional: `xenocanto-api`. Filtros útiles: `gen:`, `sp:`, `cnt:"chile"`, `q:A`.
- Nota: el sitio de Xeno-canto bloquea las consultas automáticas de Claude (protección Anubis); las consultas deben correrlas ustedes con su propia key.

## Archivos y herramientas ya generados
- `data/idea-inicial-descartada/xc_gorrion_check.py`: revisa metadatos en Xeno-canto (gorrión Passer domesticus, chincol Zonotrichia capensis, cotorra Myiopsitta monachus; Chile vs. mundo). Lee la key de la variable de entorno `XENO_CANTO_API_KEY`. Opción `--download N` baja N audios calidad A/B a `audios_ejemplo`. PENDIENTE: ejecutarlo y compartir el resultado para elegir especies.
- Página de disponibilidad (Artifact de Claude, requiere cuenta Claude): https://claude.ai/artifact/XnyLdxDoLyCd8KnMgnUjdp
- Planilla de disponibilidad para Google Sheets (sin cuenta Claude): `scratchpad/out/slim.xlsx`, con pestañas Grupo (conteo por hora), Quiénes (iniciales NT/PR/NC/LD) y una pestaña por persona (se marca con X, horario 08:00–23:00, Lun–Dom). Subida a Drive pendiente: el primer intento falló por una cadena base64 inválida y el segundo con "invalid argument".

## Avance 26 oct (Idear y Prototipar)
- `xc_gorrion_check.py` ya se ejecutó: en Chile hay gorrión 6, chincol 92 y cotorra 8 grabaciones (mundo: 3.534, 1.024 y 281). Decisión: entrenar con datos mundiales y dejar las chilenas y las propias para prueba; separar conjuntos por grabador (`rec`).
- `xc_especies_candidatas.py`: evalúa 21 especies candidatas (criterio ≥100 A/B y ≥20 grabadores en el mundo). Desde el 26 nov, el script y sus salidas están archivados en `data/idea-inicial-descartada/`.
- `docs/ideacion_y_prototipos.md`: idea aterrizada, prototipos P1–P5 por componente, riesgos.
- Plan de Acción completado hasta "Resumen del cronograma" (roles por integrante son propuesta a confirmar con el equipo).

## Clase 09 (29 oct): prototipo y pitch
- Material en `../Clase 09 - Pitch/` (PDF, Hoja de Trabajo .docx, rúbrica .csv e instrucciones). Los archivos que se generen para esta clase van en esa carpeta.
- Notebook `Clase 09 - Pitch/clase09_las_cotorras.ipynb`: 5 especies (chincol, zorzal, tórtola, gorrión, cotorra), MFCC + LogReg/RandomForest, separación por grabador, Test Card con umbral de 6 de cada 10, app Gradio solo en Colab (sin Space por ahora). Entrega: 5 nov, 23:59.
- La Hoja de Trabajo NO se edita automáticamente: Claude da las respuestas sección por sección en el chat. El guion mejorado y la Learning Card van después de la retroalimentación de la clase.

## Avance 24 nov (base BirdNET 2.4)
- Plan vigente en `docs/plan_modelos_y_cronograma.md`; almacenamiento en `docs/analisis_almacenamiento_audio.md`.
- Código en notebooks (`notebooks/01_inventario_xc.ipynb`, `01b_lista_chile_equivalencias.ipynb` de Pablo, `02_descarga_audios.ipynb`, `03_embeddings_birdnet24.ipynb`).
- Orden de datos (26 nov): metadatos en `data/metadata/` (inventario, manifiesto, equivalencias, lista Chile) y etiquetas y filtro geográfico de los modelos en `data/referencias/`, ambos dentro del proyecto (Drive). En `D:\Proyectos\BirdSonar` (variable `BIRDSONAR_DATA` = `AUDIO_RAIZ`) quedan solo `audio/` y `embeddings/` (caché de `.npy` por grabación). Lo que se comparte son los paquetes por especie en `data/embeddings/birdnet24/<Especie>.npz` (arrays `emb`, `id`, `ini`, `n`); el conjunto se lee siempre del manifiesto (notebook 03, `cargar_conjunto`). La columna `archivo` del manifiesto es relativa a `AUDIO_RAIZ`. Los notebooks encuentran la raíz del proyecto subiendo desde `cwd` (o con `BIRDSONAR_PROYECTO`).
- 308 especies, A/B sin ND, tope 200 por especie; división 70/15/15 por grabador (Chile y mundo por separado), Chile subidas desde 2025-04-01 siempre a prueba; criterio de trabajo ≥20 grabaciones y ≥30 min; audios originales sin convertir ni borrar (~31 GB), descarga a 1 solicitud/s.
- Descarga completa (25 nov): 12.999 de 13.002 audios en `D:/Proyectos/BirdSonar/audio`, 31,2 GB, 14,7 h. XC257405, XC257406 (500) y XC971474 (404) se reintentaron y se descartaron del manifiesto.
- Corrección 25 nov: la división agrupa por grabador normalizado (`rec_norm`; antes 18 nombres duplicados causaban fuga en 13 especies). Selección congelada (`CONGELAR_SELECCION`), respaldo en `manifest_descarga_v1.csv`. - Notebook 03 (`notebooks/03_embeddings_birdnet24.ipynb`, 26 nov): BirdNET 2.4 vía `birdnet` 1.6 + `ai-edge-litert` (instalados en Python 3.14), lectura propia con soundfile + resample a 48 kHz (el remuestreo interno de `birdnet` falla con algunos archivos), un `.npy` float16 por grabación en `embeddings/birdnet24/`, reanudable; la división se lee siempre del manifiesto. Piloto de 50 OK. Presentación de avances para el equipo (27 nov): https://claude.ai/artifact/KY5DcjHfVRwfZV17CsHhjz
- Decisiones 26 nov: criterio de viabilidad sobre el TOTAL de la especie (antes de dividir); división 70/15/15 medida en MINUTOS, orden aleatorio de grabadores y sorteo propio por especie; sin excepciones (la de *Tachyeres pteneres* se descartó: queda sin entrenamiento y fuera de M1–M3). Cifras: 20g_30m = 13 Chile / 79 Mundo; evaluables 71 (no vista 27, 222 grabaciones). Propuestas para el equipo (clase "pocos ejemplos" con ≥3 grabaciones de entrenamiento = 184 especies, YouTube + sintéticos para escasas, experimento de fuga) en el plan, sección 3.4.

## Avance 26 nov (equivalencias y división)
- Pablo hizo el notebook 01b: lista Chile (306 de 308), equivalencias XC ↔ BirdNET 2.4 ↔ V3.0 ↔ Perch (`data/metadata/equivalencias_nombres.csv`) y revisión de la división. Detalle en `docs/lista_chile_equivalencias.md`.
- La división se rehízo con `rec_norm`, por minutos y con semilla por especie: sin fuga, 71 especies evaluables y 27 no vistas. Es la división definitiva: no se vuelve a sortear salvo para corregir errores de datos. Comparación en `docs/division_conjuntos_comparacion.md`.
- Decisión del equipo (26 nov): M2/M3 = cabeza propia (sklearn/Keras) entrenada por nosotros sobre los embeddings del notebook 03 (`cargar_conjunto`), no el comando `train` de BirdNET-Analyzer. En la web: extractor de embeddings de 2.4 en ONNX + nuestra cabeza. M0 y M1 no entrenan nada sobre embeddings (M1 los reutiliza solo como atajo de cálculo: embedding + capa final de 2.4 = salida del modelo completo).

## Avance 26 nov (M0 y M1)
- `notebooks/04_arnes_evaluacion.ipynb`: arnés común (se carga con `%run`). Unidad = grabación; puntaje = promedio de probabilidad entre ventanas (elegido con la validación chilena de M1); acierto según la clase del modelo en `equivalencias_nombres.csv` (V3.0 por nombre y, si falta, por código eBird). Resultados en `modelos/resultados.csv`.
- `06_M1_birdnet24_chile.ipynb` (hecho): la salida de 2.4 = capa densa `CLASS_DENSE_LAYER` sobre el embedding, así que M1 = `emb @ W.T + b` sobre los embeddings del nb 03. Filtro Chile = 751 clases. Prueba no vista: top-1 80,7 %, F1 0,839; completa: 77,8 %, F1 0,787 (sin filtro 73,8 % / 70,8 %).
- `05_M0_perch2_v3.ipynb` (hecho, 27 nov): V3.0.1 ONNX FP32 (Zenodo, 345 MB) y Perch 2.0 ONNX (`justinchuby/Perch-onnx`, 409 MB) con onnxruntime, en `D:/Proyectos/BirdSonar/modelos/base/`; puntajes y embeddings por ventana de validación y prueba chilenas en `D:/Proyectos/BirdSonar/predicciones/`. Decisión del usuario (27 nov): **M0 = V3.0 + su filtro Chile** (geomodelo V3.0.4 ≥ 0,03, 839 clases; mismo trato que M1): no vista top-1 74,5 %, F1 0,734; completa 76,2 %, F1 0,779. M1 sigue arriba (80,7 % / 77,8 %). Sin filtro: V3.0 73,1 %, Perch 61,4 %. Muchos errores de V3.0 son aves de fondo (22 de 133 declaradas en `also`; top-3 96,6 % vs. 93,1 % de M1).
- Agregación de V3.0 elegida en validación (27 nov): promedio (F1 0,788) sobre máximo (0,785); en prueba no vista el máximo baja a 69,0 %. M0 y M1 usan el promedio. `registrar(..., agregacion=)` registra ambas.
- Arnés: `ACEPTA_TAMBIEN` = especies que XC trata en sentido amplio y un modelo divide (chercán: V3.0 *T. musculus* o *T. aedon*, ambas acierto).
- Perch entrega logits de softmax: el arnés tiene `agregar(..., activacion=)` ('sigmoide' 2.4, 'softmax' Perch, 'ninguna' V3.0); softmax elegida con la validación chilena (68,0 % vs. 46,0 %).
- `05b_verificacion_perch_tf.ipynb`: Perch oficial de Kaggle en TensorFlow 2.21 (kernel `BirdSonar TF (Py 3.12)`, entorno `D:/Proyectos/BirdSonar/entornos/py312-tf`) vs. ONNX en 20 grabaciones: top-1 igual en 121/121 ventanas, dif. máx. de logits 0,004. El ONNX queda validado.
- Notebook 03 terminado: 12.998 de 12.999 grabaciones; falta XC1141588 (*Hirundo rustica*, entrenamiento, MP3 dañado al final).

## Avance 28 nov (M2)
- `notebooks/07_M2_cabeza_propia.ipynb`: cabeza softmax sobre los embeddings de 2.4, **inicializada con la capa de salida de 2.4** (especies sin clase en 2.4 parten en cero), Adam + L2 hacia los pesos de 2.4; desde cero rinde ~10 pp menos en validación. Clases = Lista Chile con ≥ 3 grabaciones de entrenamiento propias (Mundo 261, Chile 133). Selección en la validación chilena (F1 macro, luego top-1). Arnés: `evaluar(..., modelo="propio")`.

## Decisiones del equipo (28 nov)
- **Modelo a batir = M1 con las 233 clases de la app** (`lista_app`); M1 con 751 clases queda de referencia. **Top-1 = métrica principal**; top-3 solo para el panel de alternativas.
- Clase **"pocos ejemplos" confirmada** (≥ 3 grabaciones de entrenamiento).
- *Laterallus spiloptera* y *Megarynchus pitangua* fuera de la app **y de la evaluación** (`FUERA_DE_APP` en el arnés): prueba completa = 555 grabaciones, 70 especies (antes 558/71). Se volvieron a correr los notebooks 05–07; copia de las cifras anteriores solo en el scratchpad de la sesión.
- **Pares que 2.4 junta en M2/M3** (`PAREJAS`, `clase_propia` en el arnés): si la cabeza tiene las dos especies, las separa; si falta una, sus grabaciones se entrenan y se aciertan con la otra (clase madre). Solo cambia M2-Chile (*N. phaeopus* → *N. hudsonicus*, *T. alba* → *T. furcata*).
- **Sin YouTube.** Pablo prepara el notebook de sintéticos (lo corremos nosotros con los audios de D:); las proporciones y versiones de M3 vienen en ese notebook.
- App: especie más probable con foto; la 2.ª y 3.ª solo con su nombre, bajo el texto "La IA podría cometer errores, tal vez es una de las siguientes". Fotos: propuesta de pedirlas en línea a la API de iNaturalist (`default_photo`: `medium_url`, `license_code`, `attribution`), sin guardar imágenes. El modelo final y el umbral de "no estoy seguro" se definen después de M3. Experimento de fuga: al final, si hay tiempo.
- Cifras vigentes (prueba no vista / completa, top-1 · F1): M1-app 83,4 % · 0,850 / 80,5 % · 0,801; M2-Mundo 81,4 % · 0,861 / 81,3 % · 0,814 (empata en top-1, gana en F1); M2-Chile 72,4 % · 0,720 / 76,4 % · 0,688 (cifras del 29 nov, sin XC783602); M1-751 80,7 % · 0,839 / 78,2 % · 0,800; M0 74,5 % · 0,734 / 76,6 % · 0,790.

## Avance 28 nov (sintéticos para M3)
- Lo de Pablo se integró a `notebooks/08_datos_sinteticos.ipynb`, `docs/datos_sinteticos.md`, `docs/LEEME_datos_sinteticos.txt` y `data/metadata/especies_sinteticos.csv`; la carpeta `datos_sinteticos_para_Nicolas` se eliminó. Ajustes: B sin *L. spiloptera* (11 especies); la escucha ya no incrusta audio en el notebook; paso 8 = lista de escucha priorizada por el control de BirdNET.
- Corrida completa (50 min, librosa 1.0): 3.703 sintéticos (A 3.559 a 1:3, B 144 a 1:9), todas las verificaciones OK. Audios en `D:/Proyectos/BirdSonar/audio_sintetico/` (2,3 GB), embeddings en `data/embeddings/birdnet24_sint/` (Drive, 67 MB), manifiesto `data/metadata/manifest_sinteticos.csv`. Se leen con `cargar_sinteticos()` del nb 08.
- Escucha hecha (28 nov) con `D:/Proyectos/BirdSonar/escucha_sinteticos/lista_escucha.html` (103 sintéticos: 24 prioritarios + 79 al azar): 20 descartes (16 de A, 4 de B) anotados en `DESCARTAR` del nb 08; quedan 3.683.

## Avance 28 nov (M3)
- `notebooks/09_M3_sinteticos.ipynb`: M3 = M2-Chile + sintéticos de A (proporción elegida en validación: 1:3, λ 0,1, 3 épocas); M3+ = + grupo B (11 especies, 1–2 reales + 1:9), reportado aparte. Salidas en `modelos/M3/` y `modelos/M3/M3_mas/`; registrados en `resultados.csv` como M3 `chile` y `chile_mas`.
- Prueba del 29 nov, sin descartes ni XC783602 (no vista / completa, top-1 · F1): M3 69,0 % · 0,700 / 75,3 % · 0,688 (≈ o bajo M2-Chile); M3+ 81,4 % · 0,832 / 81,3 % · 0,811. **M1-app, M2-Mundo y M3+ empatan en top-1** (±3–4 grabaciones; cambios mínimos de datos mueven 1–2 pp). La señal de "acento" del 28 nov desapareció.
- Lecturas: los sintéticos no mejoran las especies con datos (proporciones empatadas en validación); control de M3+: sin sintéticos de B llega a 75,0 % en el grupo B (con 1:9, 81,2 %), así que la mejora viene sobre todo de dar clase a las especies con 1–2 grabaciones.
- **M3-Mundo+** (29 nov, propuesta del equipo; nb 09, `modelos/M3/M3_mundo_mas/`, M3 `mundo_mas`): M2-Mundo + sintéticos con los criterios de M3+ (A 1:3, B 1:9); 262 clases (261 de M2-Mundo + *N. perdicaria*, la única de B sin 3 grabaciones en Chile + mundo), cubre las 70 evaluables; λ 0,1, 2 épocas. Prueba no vista / completa: **83,4 % · 0,863 / 82,0 % · 0,827** (empata con M1-app en la no vista, mejor en la completa por 4 grabaciones sobre M2-Mundo). El control sin sintéticos da 82,1 % / 82,0 %: la mejora viene de la clase nueva (3 de los 4 aciertos), no de los sintéticos. Los cuatro mejores siguen empatados en top-1.
- XC783602 (bandurria, entrenamiento chileno, q B): es *begging call* de juvenil junto a la Carretera Austral; BirdNET 2.4 da ≤ 0,004 a la bandurria y "Engine" en 6 de 14 ventanas. Excluida el 29 nov: `data/metadata/grabaciones_excluidas.csv` (lo leen el arnés, `cargar_conjunto` del nb 03 y las fuentes del nb 08); sus 5 sintéticos (90232010/11/12/41/51) van en `DESCARTAR` (25 descartados). No se excluye en bloque por puntaje de BirdNET (481 de 7.853 de entrenamiento con máx. < 0,01, muchas de calidad A).

## Pendientes
1. Subir la planilla de disponibilidad a Google Drive (o entregar el .xlsx para que la suban a mano y la compartan con "cualquiera con el enlace: editor").
2. Ejecutar `xc_especies_candidatas.py` con la API key y definir la lista final de especies.
3. Redactar la descripción de 3–5 frases del PJ5 para el profesor (vence 29 oct).
4. Preparar una diapositiva de apoyo para el pitch de 2 minutos.
5. Completar la planilla WBS del curso (no está en la carpeta).

## Para trabajar en Claude Code
- Este archivo es un resumen; los textos completos de Objetivo/Resumen/Método/Datos y el guion de 2 minutos están en el historial del chat y no se reproducen aquí. Pegarlos en `docs/` del repo cuando se confirmen.
- Estructura del proyecto: `data/` (metadata, referencias, idea-inicial-descartada; los audios están en D:), `notebooks/` (todos, sin importar el autor), `docs/`, `modelos/` (26 nov: lo propio y liviano de cada experimento en `M0_perch2_v3/`, `M1_birdnet24_chile/`, `M2_chile/`, `M2_mundo/`, `M3/`, `web/`; ver su README). Los modelos base van en `D:/Proyectos/BirdSonar/modelos/base` (`BIRDNET_APP_DATA`, ya fijada en el notebook 03; BirdNET 2.4 ya está ahí). Las contribuciones del equipo se integran a estas carpetas, no en carpetas aparte.
- Nunca subir la API key de Xeno-canto al repositorio; usar variable de entorno o `.env` ignorado por git.

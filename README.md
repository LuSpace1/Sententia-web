# Sententia

**Democratizando el acceso al conocimiento legal en Chile.**

Sententia es un asistente legal basado en inteligencia artificial, diseñado como MVP (Producto Mínimo Viable) para demostrar la integración de **Generación Aumentada por Recuperación (RAG)** utilizando modelos de lenguaje open source ejecutados localmente vía Ollama, sin depender de servicios de IA externos ni suscripciones. La descarga inicial de los modelos requiere conexión a internet; el procesamiento posterior es local.

Está orientado a estudiantes, personas naturales, emprendedores y PYMES que necesitan resolver dudas legales pero no pueden acceder a asesorías jurídicas costosas o suscripciones premium de IA.

## Stack tecnológico

**Backend**: Django 5.2 + Django REST Framework 3.16, ChromaDB (base de datos vectorial), LangChain (langchain-ollama, langchain-chroma, langchain-community), PyPDF para carga de documentos.

**Frontend**: React 19 con TypeScript 6, Vite 7, Tailwind CSS v4. Autenticación mediante React Context API. Comunicación HTTP con axios. Renderizado Markdown con react-markdown y remark-gfm.

**Modelos locales**: Todo el procesamiento se ejecuta a través de Ollama. Los modelos configurados por defecto son:
- `qwen3:8b` — modelo de lenguaje para generar respuestas basadas en contexto legal (modo *thinking* desactivado para reducir latencia y evitar respuestas vacías)
- `qwen3-embedding:0.6b` — modelo de embeddings para búsqueda semántica en la base vectorial

Ambos modelos pueden reemplazarse modificando las variables de entorno correspondientes. Los parámetros de inferencia (temperatura, `top_p`, contexto, semilla) también están expuestos en `.env` para que el comportamiento sea reproducible.

## Arquitectura RAG

El sistema sigue el paradigma RAG en tres etapas:

1. **Indexación**: Los documentos PDF de la carpeta `data/` se dividen en fragmentos (chunks) utilizando `RecursiveCharacterTextSplitter` con separadores adaptados a documentos legales (ARTÍCULO, TÍTULO, LIBRO). Cada fragmento se convierte en un vector mediante el modelo de embeddings y se almacena en ChromaDB.

2. **Recuperación**: Al recibir una consulta, el sistema verifica primero que el mejor resultado supere el umbral `RAG_MIN_RELEVANCE` y luego busca los fragmentos más relevantes usando MMR (Maximum Marginal Relevance) con `k=6` documentos y `fetch_k=16`. Además mantiene un índice auxiliar de artículos (SQLite FTS5) construido desde los PDFs: si la consulta menciona "Artículo 160", recupera el texto exacto de ese artículo y lo antepone al contexto, sin depender de la similitud vectorial. Para consultas frecuentes sin número de artículo existe un mapeo editable en `data/topic_articles.json` (por ejemplo, "feriado anual" → Art. 67); es una semilla mínima que debe revisarse jurídicamente antes de ampliarla. Las consultas se embeden con el prefijo de instrucción que exige Qwen3-Embedding; los documentos se indexan sin ese prefijo. Si existe historial de conversación, la pregunta se reformula primero con una instancia del modelo sin *thinking*.

3. **Generación**: El contexto recuperado se envía junto con la pregunta del usuario al modelo LLM local. La respuesta se redacta estrictamente basada en ese contexto, con citas a los artículos correspondientes cuando están disponibles en los fragmentos recuperados. Un validador posterior comprueba que las citas `[Fuente N]` existan y que los artículos mencionados aparezcan en el contexto y en la fuente citada; si el modelo inventa una fuente o no cita ninguna, se reintenta una vez en modo normal y, si persiste, se elimina la cita inválida y se advierte al usuario. La respuesta puede entregarse completa o en streaming NDJSON.

El sistema incluye además un clasificador de consultas que detecta saludos, agradecimientos y despedidas mediante expresiones regulares, respondiendo de forma adecuada sin invocar al LLM ni a la base vectorial, reduciendo latencia y uso innecesario de recursos.

## Requisitos previos

- Python 3.12+ gestionado con `uv`
- Node.js 20+
- [Ollama](https://ollama.com/) instalado y en ejecución

```bash
ollama pull qwen3:8b
ollama pull qwen3-embedding:0.6b
```

## Instalación

```bash
git clone <url-del-repo>
cd sententia-web

# Backend
uv sync --all-packages
cp backend/.env.example backend/.env
# Editar backend/.env con SECRET_KEY propio (opcional)
uv run python backend/manage.py migrate
# Opcional: preconstruir el índice de artículos (evita ~35 s en la primera consulta)
uv run python backend/manage.py rebuild_article_index
# Opcional: construir una colección Chroma con chunks por artículo y evaluarla
uv run python backend/manage.py reindex_corpus_articles
uv run python backend/manage.py runserver

# Frontend (nueva terminal)
cd frontend
npm install
cp .env.example .env
npm run dev
```

> `uv sync --all-packages` se ejecuta desde la raíz del proyecto, donde el archivo `.python-version` define la versión de Python y `pyproject.toml` configura el workspace con el miembro `backend/`. Usa `--all-packages` para instalar también las dependencias del backend.

Abrir `http://localhost:5173` en el navegador. Registrarse o acceder como invitado.

## Variables de entorno

### Backend (`backend/.env`)

| Variable | Valor por defecto | Descripción |
|---|---|---|
| `SECRET_KEY` | — | Clave secreta de Django |
| `DEBUG` | `True` | Modo depuración |
| `ALLOWED_HOSTS` | `localhost,127.0.0.1` | Hosts permitidos |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173` | Origen del frontend |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Dirección del servidor Ollama (aplica a generación y embeddings) |
| `OLLAMA_LLM_MODEL` | `qwen3:8b` | Modelo para generar respuestas |
| `OLLAMA_EMBED_MODEL` | `qwen3-embedding:0.6b` | Modelo para embeddings |
| `OLLAMA_TEMPERATURE` | `0.1` | Temperatura de muestreo (baja para respuestas jurídicas estables) |
| `OLLAMA_TOP_P` | `0.9` | Muestreo de núcleo |
| `OLLAMA_NUM_CTX` | `8192` | Ventana de contexto; evita truncar el system prompt y las fuentes |
| `OLLAMA_NUM_PREDICT` | `1024` | Máximo de tokens a generar por respuesta |
| `OLLAMA_REASONING` | `False` | Desactiva el modo *thinking* del modelo en el chat |
| `OLLAMA_KEEP_ALIVE` | `30m` | Tiempo que Ollama mantiene el modelo cargado |
| `OLLAMA_SEED` | `42` | Semilla para respuestas reproducibles |
| `OLLAMA_EMBED_QUERY_PREFIX` | `Instruct: Given a Chilean legal question, retrieve relevant legal articles` | Instrucción que se antepone solo a las consultas; vaciar si el embedder no la usa |
| `RAG_MIN_RELEVANCE` | `0.30` | Score mínimo del mejor fragmento para responder |
| `RAG_TOP_K` / `RAG_FETCH_K` | `6` / `16` | Documentos finales y candidatos en la recuperación del corpus |
| `RAG_PRIVATE_TOP_K` / `RAG_PRIVATE_FETCH_K` | `3` / `9` | Equivalentes para documentos privados |
| `RAG_LEXICAL_ENABLED` | `True` | Activa el índice FTS5 para recuperar el texto exacto de artículos citados |
| `RAG_CITATION_RETRY` | `True` | Reintenta una vez si la respuesta no cita fuentes o cita fuentes inexistentes |
| `RAG_RERANK_ENABLED` | `True` | Reordena los candidatos con un cross-encoder local |
| `RAG_RERANK_TOP_K` | `6` | Documentos que se conservan después del reranking |
| `RAG_RERANK_CANDIDATES` | `12` | Candidatos densos que se recuperan antes de rerankear |
| `RAG_RERANK_MODEL_DIR` | `data/models/mmarco-minilmv2-reranker` | Cross-encoder multilingüe mMARCO MiniLMv2 (Apache 2.0) |
| `RAG_BOOTSTRAP_DEFAULT_DATA` | `True` | Indexar PDFs automáticamente al iniciar |
| `RAG_CORPUS_COLLECTION` | `langchain` | Colección Chroma del corpus; usar `langchain_articles` tras la reindexación por artículo |

### Frontend (`frontend/.env`)

| Variable | Valor por defecto | Descripción |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:8000` | URL del backend en desarrollo |

## Herramientas de caso

Además del chat, Sententia incorpora un flujo de trabajo pensado para consultas legales reales:

- **Consulta guiada**: un formulario ordena hechos, objetivo, plazos y pruebas antes de consultar. La respuesta se estructura en hechos, problema jurídico, normativa, análisis, riesgos y próximos pasos.
- **Próximos pasos**: las respuestas aplicadas incluyen un plan de acciones concretas; la interfaz lo muestra como una lista de verificación.
- **Resumen exportable**: genera un documento Markdown con hechos, normativa citada, puntos abiertos y próximos pasos para revisión por un profesional.
- **Borradores**: produce cartas de reclamo, demandas, recursos, contratos o poderes a partir de la conversación. Los datos faltantes quedan marcados como `[COMPLETAR: ...]` y el borrador se guarda asociado al caso.
- **Revisión de documentos**: analiza un documento privado y devuelve hallazgos priorizados (alta, media, baja), cláusulas de riesgo, formalidades ausentes, próximos pasos y fuentes legales de apoyo. El análisis estructurado es determinista; si Ollama no está disponible, el informe se genera igualmente sin LLM. Cada revisión queda guardada y se puede descargar en Markdown.
- **Vigencia formal del corpus**: cada documento compartido puede registrar versión, estado, fechas de vigencia y una URL de fuente oficial. Esa información se muestra junto a las citas y se entrega al modelo. Los enlaces solo aparecen si el equipo administrador los registra; no se generan URL automáticamente.
- **Modo estudiante**: añade definiciones y preguntas de repaso, y se guarda como preferencia de la cuenta.
- **Feedback ligado a fuentes**: permite valorar una respuesta y señalar si una fuente concreta fue incorrecta, incompleta o estaba desactualizada.

## API REST

| Ruta | Método | Autenticación | Descripción |
|---|---|---|---|
| `/api/chat/` | POST | Token requerido | Envía consulta legal y recibe citas, fuentes y próximos pasos; con `stream: true` devuelve NDJSON (`token`/`done`) |
| `/api/conversations/` | GET, POST | Token requerido | Lista y crea conversaciones persistentes |
| `/api/conversations/<id>/` | GET, PATCH, DELETE | Token requerido | Consulta, renombra, fija, oculta o elimina una conversación |
| `/api/conversations/<id>/summary/` | POST | Token requerido | Genera un resumen exportable para asesoría profesional |
| `/api/conversations/<id>/drafts/` | GET, POST | Token requerido | Lista y genera borradores legales del caso |
| `/api/drafts/<id>/` | DELETE | Token requerido | Elimina un borrador propio |
| `/api/messages/<id>/feedback/` | POST, DELETE | Token requerido | Registra o elimina la valoración de una respuesta |
| `/api/documents/` | GET, POST | Token requerido | Lista y sube documentos privados del usuario |
| `/api/documents/<id>/` | DELETE | Token requerido | Elimina un documento privado, sus fragmentos y sus revisiones |
| `/api/documents/<id>/review/` | GET, POST | Token requerido | Consulta la última revisión o genera una nueva con hallazgos y fuentes |
| `/api/preferences/` | GET, PATCH | Token requerido | Consulta y actualiza el modo estudiante |
| `/api/corpus/` | GET | Token requerido | Lista el corpus compartido y su vigencia registrada |
| `/api/corpus/<id>/` | PATCH | Token requerido (staff) | Actualiza la vigencia, la fuente oficial y las notas de un documento del corpus |
| `/api/train/` | POST | Token requerido | Sube e indexa documento PDF/TXT/MD al corpus compartido |
| `/api/models/pull/` | POST | Token requerido | Descarga modelo de Ollama (streaming NDJSON) |
| `/api/register/` | POST | Sin autenticación | Crea usuario nuevo |
| `/api/login/` | POST | Sin autenticación | Inicia sesión, devuelve token |
| `/api/demo-login/` | POST | Sin autenticación | Acceso como invitado |

### Privacidad de documentos

Los documentos personales se guardan en `data/private/<user_id>/` y se indexan en una colección Chroma independiente (`private_user_<user_id>`). No se agregan al corpus compartido y se eliminan junto con sus fragmentos cuando el usuario borra el documento. La revisión de un documento también es privada: solo usa el texto del archivo y fuentes del corpus compartido, y no entrena ni modifica el corpus. La privacidad efectiva depende de cómo se despliegue el servidor: ejecutar los modelos con Ollama en el mismo equipo reduce la exposición, pero no convierte por sí solo el despliegue en 100 % local.

## Documentos legales incluidos

La carpeta `data/` contiene once PDFs con legislación chilena:

- Constitución de Chile
- Código Civil
- Código Penal
- Código Procesal Penal
- Código del Trabajo
- Código de Comercio
- Código Tributario
- Código Sanitario
- Código de Minería
- Código de Procedimiento Civil
- Código Orgánico de Tribunales

Se indexan automáticamente la primera vez que se inicia el backend. Para agregar documentos adicionales existen dos formas:

1. Desde la interfaz web: menú de ajustes > pestaña "Entrenar" > seleccionar archivo.
2. Desde la shell de Django:
   ```bash
   uv run python backend/manage.py shell
   >>> from core.rag_logic import LegalRAG
   >>> rag = LegalRAG()
   >>> rag.ingest_file("ruta/al/documento.pdf")
   ```

## Estructura del frontend

```
src/
├── main.tsx                            # Punto de entrada
├── App.tsx                             # Router y AuthProvider
├── utils.ts                            # Función generateId()
├── types/index.ts                      # Interfaces compartidas
├── context/
│   ├── AuthContextData.ts              # Definición del contexto
│   ├── AuthContext.tsx                 # Provider con persistencia en localStorage
│   └── useAuth.ts                      # Hook personalizado
├── services/api.ts                     # Cliente HTTP con tipado genérico
├── pages/
│   ├── Chat.tsx                        # Página principal del chat
│   ├── LandingPage.tsx                 # Página de aterrizaje
│   ├── Login.tsx                       # Inicio de sesión
│   └── Register.tsx                    # Registro de usuario
├── components/
│   ├── ChatSidebar.tsx                 # Navegación lateral con historial y acciones del caso
│   ├── ChatMessages.tsx                # Mensajes, fuentes, próximos pasos y feedback
│   ├── ChatInput.tsx                   # Entrada de texto con auto-resize y consulta guiada
│   ├── SettingsModal.tsx               # Configuración, modo estudiante y vigencia del corpus
│   ├── DocumentsModal.tsx              # Documentos privados por usuario
│   ├── DocumentReviewModal.tsx         # Hallazgos, fuentes e informe de un documento
│   ├── GuidedConsultationModal.tsx     # Formulario de consulta guiada por problema
│   ├── CaseToolsModal.tsx              # Resumen exportable y borradores legales
│   ├── CustomAlert.tsx                 # Diálogo de confirmación reutilizable
│   └── ModelDownloadBanner.tsx         # Progreso de descarga de modelos
├── styles/                             # Estilos específicos de páginas
└── index.css                           # Tailwind CSS v4 con tema Gold Glassmorphism
```

## Reranker local (opcional)

Después de recuperar los candidatos densos, un cross-encoder multilingüe los reordena antes de construir el contexto. Se usa mMARCO MiniLMv2 multilingüe en formato ONNX (~225 MB), con licencia Apache 2.0, ejecutado en CPU con `onnxruntime`; no requiere torch ni GPU.

- La primera consulta descarga el modelo en `data/models/mmarco-minilmv2-reranker` (ignorado por git). Si no hay red o el modelo no está disponible, el sistema sigue funcionando con el orden denso.
- Añade aproximadamente 0,5–1 s por consulta en CPU.
- Se controla con `RAG_RERANK_ENABLED`, `RAG_RERANK_TOP_K`, `RAG_RERANK_CANDIDATES` y `RAG_RERANK_MODEL_DIR`.
- Las páginas de índice y los fragmentos que empiezan a mitad de frase se descartan antes del reranking.
- El modelo por defecto es Apache 2.0. Jina Reranker v2 ofrece mayor precisión, pero su licencia CC-BY-NC-4.0 no permite uso comercial; si se evalúa, debe revisarse la licencia según el caso de uso.

## Reindexación por artículo (opcional)

El índice denso original usa ventanas de 1.600 caracteres. Para mejorar la recuperación semántica se puede construir una colección paralela con chunks que comienzan en cada artículo:

```bash
uv run python backend/manage.py reindex_corpus_articles
# Luego, en backend/.env:
# RAG_CORPUS_COLLECTION=langchain_articles
```

La colección actual (`langchain`) no se modifica. La nueva incluye metadatos de artículo y página, se puede probar con `--limit` y reconstruir con `--force`. La construcción completa puede tardar varios minutos según el hardware. Requiere reiniciar el backend.

## Limitaciones

- El rendimiento depende del hardware local. `qwen3:8b` en cuantización Q4 requiere aproximadamente 5,2 GB de VRAM/RAM; con 8 GB conviene mantener `OLLAMA_NUM_CTX` en 8192 y no cargar un segundo modelo grande al mismo tiempo.
- La base de conocimiento inicial abarca once documentos, lo que significa que áreas completas del derecho chileno no están cubiertas.
- El sistema de reformulación de preguntas utiliza el mismo LLM (sin *thinking*), añadiendo una llamada corta en consultas con historial.
- El validador de citas comprueba que la fuente exista y que el artículo aparezca literalmente en el contexto; no verifica la vigencia legal ni la correcta interpretación de la norma. La URL oficial es un metadato declarado por el equipo administrador: la aplicación no comprueba que el enlace siga disponible ni que el archivo coincida con esa versión.
- El lookup exacto de artículos funciona cuando la consulta menciona el número o coincide con un tema del mapeo `data/topic_articles.json`. Las consultas semánticas fuera de ese mapeo siguen dependiendo del ranking denso y pueden recuperar fragmentos genéricos; la siguiente mejora es un reranker o una reindexación por artículo.
- El índice de artículos se construye en la primera consulta (unos 35 s con los once PDFs actuales) o anticipadamente con `rebuild_article_index`. Debe reconstruirse si se agregan o actualizan documentos del corpus.
- Las tipografías Newsreader y Sora están self-hosteadas en `frontend/public/fonts` bajo SIL OFL 1.1; no se requieren CDNs en runtime.
- Este proyecto no reemplaza la asesoría legal profesional. Las respuestas se generan en base al contexto recuperado y pueden contener errores si el contexto es insuficiente o impreciso.

## Diseño visual

El tema Gold Glassmorphism utiliza fondos oscuros (#0a0a0f), acentos dorados (#c3a564) y paneles con efecto blur. La tipografía emplea Newsreader para títulos y Sora para texto, servidas localmente desde `frontend/public/fonts`. Las animaciones son sutiles y la interfaz es responsiva con sidebar colapsable en dispositivos móviles.

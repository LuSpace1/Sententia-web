import os
import json
import random
import re
import urllib.request
from pathlib import Path

from decouple import config
from langchain_chroma import Chroma
from langchain_community.document_loaders import PyPDFLoader, TextLoader
from langchain_core.messages import AIMessage, HumanMessage
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from langchain_ollama import ChatOllama, OllamaEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter


# Ruta absoluta al directorio de la base de datos vectorial
_CHROMA_DIR = str(Path(__file__).resolve().parent.parent.parent / "data" / "chroma_db")
_DATA_DIR = Path(__file__).resolve().parent.parent.parent / "data"
_SUPPORTED_EXTENSIONS = (".pdf", ".txt", ".md")

class ModelDependencyError(RuntimeError):
    """Se usa cuando falta un modelo requerido en Ollama."""

    def __init__(self, model_name: str, purpose: str):
        super().__init__(f'Falta el modelo de Ollama "{model_name}"')
        self.model_name = model_name
        self.purpose = purpose

# Prompt para reformular preguntas de seguimiento como preguntas independientes
_CONTEXTUALIZE_PROMPT = """Dado el historial de conversación y la última pregunta del usuario,
que puede hacer referencia a mensajes anteriores, reformula la pregunta de forma que sea
comprensible por sí sola sin necesitar el historial. Si ya es independiente, devuélvela tal cual.
NO respondas la pregunta, solo reformúlala si es necesario."""

# Prompt del sistema para la respuesta final
_SYSTEM_PROMPT = """Eres Sententia, un asistente legal de alta precisión experto en legislación chilena.

REGLAS CRÍTICAS:
1. GROUNDING ESTRICTO: Basa tu respuesta EXCLUSIVAMENTE en el "Contexto Legal" proporcionado. No completes con conocimiento general ni con normas que no aparezcan literalmente en el contexto.
2. PROHIBICIÓN DE INVENTAR: Nunca inventes números de artículos, nombres de leyes, plazos ni sanciones específicas que no estén en el contexto. Si el contexto no contiene el dato, indícalo explícitamente con: "(dato no encontrado en el contexto provisto)".
3. RESPUESTA PARCIAL PERMITIDA: Si el contexto solo tiene información parcial, responde con lo que tienes e indica qué aspectos no pudieron ser verificados en el contexto disponible.
4. CITAS OBLIGATORIAS: Cuando el contexto contenga un artículo o ley específica, cítala entre corchetes: [Código Penal, Art. 14]. Además, indica la fuente consultada con el formato [Fuente N] usando EXCLUSIVAMENTE la numeración entregada en el contexto. Nunca cites una [Fuente N] que no exista en el contexto.
5. PRIORIZACIÓN: Si encuentras información contradictoria, prioriza las Leyes Especiales sobre los Códigos Generales.
6. TONO: Profesional, técnico y directo. Sin introducciones innecesarias.
7. CONTEXTO IRRELEVANTE: Si el contexto proporcionado NO guarda relación con la pregunta del usuario, responde de forma natural indicando que el tema no está en tu base de conocimiento legal, sin forzar respuestas usando fragmentos no relacionados. Ejemplo: si la pregunta es un saludo o tema no legal, responde cordialmente que tu especialidad es el derecho chileno.
8. ALCANCE: No emitas una conclusión definitiva sobre un caso concreto sin señalar los hechos que faltan verificar. Cuando corresponda, sugiere consultar a un profesional o a una clínica jurídica.
9. PRÓXIMOS PASOS: Si la consulta describe una situación concreta, termina con una sección "## Próximos pasos" que contenga entre 3 y 5 acciones ordenadas y verificables. No inventes plazos ni trámites que no estén respaldados por el contexto; cuando falte un dato, indícalo como algo que debe confirmarse.
10. VIGENCIA: Si el contexto indica la vigencia de una norma, úsala expresamente. Si no la indica, no afirmes que la norma está vigente: señala que la vigencia no está registrada y que debe verificarse en la fuente oficial.
11. INCERTIDUMBRE: Distingue siempre entre lo que consta en las fuentes y lo que es una inferencia o recomendación práctica.
12. NEGATIVA EXPLÍCITA: Si el contexto recuperado no contiene la norma necesaria para responder, no la suplantes. Responde "No encontré en la base de conocimiento provista la norma necesaria para responder esta consulta" y explica brevemente qué información falta. Distingue entre "no está en la base" y "no existe en la ley".
13. REGLA GENERAL VS. EXCEPCIONES: Si la pregunta pide la regla general y el contexto solo contiene excepciones, modificaciones o casos especiales, no los presentes como regla general. Indica que el contexto no contiene la norma general y qué artículo falta.

Contexto Legal:
{context}"""

_GUIDED_PROMPT_ADDENDUM = """

MODO CONSULTA GUIADA:
La consulta contiene hechos, un objetivo, plazos y pruebas aportadas por la persona. Responde con esta estructura Markdown exacta:
## Hechos relevantes
## Problema jurídico
## Normativa aplicable
## Análisis
## Riesgos y vacíos
## Próximos pasos
En "Hechos relevantes" separa lo que consta de lo que falta confirmar. En "Próximos pasos" usa una lista numerada de acciones concretas, con el orden lógico de tramitación."""

_STUDY_PROMPT_ADDENDUM = """

MODO ESTUDIANTE:
Además de la respuesta jurídica, agrega al final estas dos secciones:
## Conceptos clave
Explica en lenguaje sencillo los conceptos jurídicos centrales, definiendo cada término.
## Preguntas de repaso
Formula 3 preguntas breves que permitan comprobar si se comprendió la materia. No incluyas las respuestas."""

_SUMMARY_PROMPT = """Eres Sententia, asistente legal especializado en legislación chilena.
Redacta un resumen de la conversación para que una abogada o abogado pueda revisar el caso antes de una asesoría.

Reglas:
- No inventes hechos, normas, plazos ni montos.
- Distingue claramente entre hechos aportados por la persona, normas citadas y puntos que quedaron abiertos.
- Conserva las referencias [Fuente N] cuando aparezcan.
- Usa un tono profesional y sobrio.
- Entrega Markdown con esta estructura:
# Resumen de consulta legal
## Datos de la consulta
## Hechos y pretensiones
## Normativa y fuentes citadas
## Análisis
## Preguntas abiertas
## Próximos pasos
## Advertencia
En "Advertencia" indica que el resumen es preparado con IA, que no reemplaza la revisión profesional y que la vigencia de las normas debe verificarse en la fuente oficial.

Conversación:
{transcript}

Fuentes recuperadas:
{sources}"""

_DRAFT_PROMPT = """Eres Sententia, asistente legal especializado en legislación chilena.
Redacta un borrador de tipo "{document_type}" a partir de la conversación y las fuentes proporcionadas.

Reglas:
- Usa formato legal chileno, claro y profesional.
- No inventes hechos, nombres, RUT, domicilios, montos, tribunales ni plazos. Cuando falte un dato indispensable, escribe un marcador visible: [COMPLETAR: descripción del dato].
- Basa los fundamentos jurídicos únicamente en las fuentes de la conversación. Si una norma no está respaldada, no la cites como cierta.
- Incluye las secciones que correspondan al tipo de documento: antecedentes, hechos, fundamentos de derecho, solicitud o petitorio, y firma.
- Agrega al final una línea de advertencia: "Borrador generado con IA. Requiere revisión y firma de un profesional del derecho."
- No agregues explicaciones fuera del documento.

Instrucciones adicionales de la persona:
{instructions}

Conversación:
{transcript}

Fuentes recuperadas:
{sources}"""

_DRAFT_TYPE_LABELS = {
    "claim_letter": "Carta de reclamo",
    "demand": "Demanda",
    "protection": "Recurso de protección",
    "contract": "Contrato",
    "power": "Poder",
    "other": "Documento legal",
}

_GREETING_PATTERNS = [
    re.compile(r"^(hola|buenas|buen[ao]s? (d[ií]as|tardes|noches)|hey|hello|hi|saludos|qu[eé] tal|c[oó]mo est[aá]s|qu[eé] hay|qu[eé] pasa)\b", re.IGNORECASE),
    re.compile(r"^(gracias|muchas gracias|te agradezco|se agradece|gracias por tu|gracias por la)\b", re.IGNORECASE),
    re.compile(r"^(chao|adi[oó]s|hasta luego|nos vemos|bye|goodbye|hasta pronto|cuidate|cuídese)\b", re.IGNORECASE),
    re.compile(r"^(qui[eé]n eres|qu[eé] eres|qu[eé] puedes hacer|c[oó]mo funcionas|para qu[eé] sirves|dime qui[eé]n eres|pres[eé]ntate)\b", re.IGNORECASE),
    re.compile(r"^(est[aá]s ah[ií]|me escuchas|puedes escucharme|funcionas|hay alguien)\b", re.IGNORECASE),
    re.compile(r"^(bien y t[uú]|bien gracias|muy bien|todo bien|bien bien)\b", re.IGNORECASE),
]

_GREETING_RESPONSES = [
    "¡Hola! Soy Sententia, tu asistente legal especializado en legislación chilena. ¿En qué puedo ayudarte hoy? Puedes consultarme sobre leyes, artículos del Código Civil, Penal, del Trabajo, y más.",
    "¡Hola! ¿En qué puedo asistirte? Soy Sententia, un asistente de legislación chilena. Puedes hacerme preguntas sobre la Constitución, códigos y leyes de Chile.",
    "¡Saludos! Soy Sententia, tu asistente legal chileno. Cuéntame, ¿qué consulta jurídica tienes hoy?",
]

_THANKS_RESPONSES = [
    "¡De nada! Si tienes más preguntas legales, aquí estoy para ayudarte.",
    "Con gusto. No dudes en consultarme si tienes más dudas legales.",
    "Para eso estoy. Si necesitas algo más, solo dímelo.",
]

_ABOUT_RESPONSE = (
    "Soy Sententia, un asistente legal basado en inteligencia artificial especializado en legislación chilena. "
    "Utilizo un sistema de Retrieval Augmented Generation (RAG) para responder tus consultas basándome "
    "en documentos legales chilenos reales como la Constitución, el Código Civil, el Código Penal, el Código del Trabajo, entre otros. "
    "Funciono con modelos ejecutados localmente mediante Ollama y separo tus documentos privados del corpus compartido. "
    "La privacidad efectiva depende de cómo esté desplegado el servidor. ¿En qué puedo ayudarte?"
)


class LegalRAG:
    """clase que implementa la logica de RAG" mediante el uso de Ollama y ChromaDB"""

    def __init__(self):
        ollama_base_url = config("OLLAMA_BASE_URL", default="http://localhost:11434")
        llm_model = config("OLLAMA_LLM_MODEL", default="deepseek-r1:8b")
        embed_model = config("OLLAMA_EMBED_MODEL", default="mxbai-embed-large")
        self._bootstrap_enabled = config("RAG_BOOTSTRAP_DEFAULT_DATA", default=True, cast=bool)
        self._llm_model_name = llm_model
        self._embed_model_name = embed_model

        self.llm = ChatOllama(model=llm_model, base_url=ollama_base_url)
        self.embeddings = OllamaEmbeddings(model=embed_model)
        self._ollama_url = ollama_base_url
        self._vector_store: Chroma | None = None

    def _is_ollama_running(self) -> bool:
        """Verifica si el servidor de Ollama está respondiendo."""
        try:
            # Intentamos una petición rápida al endpoint base
            with urllib.request.urlopen(self._ollama_url, timeout=2) as response:
                return response.status == 200
        except Exception:
            return False

    def _available_ollama_models(self) -> set[str]:
        """Obtiene los nombres de modelos disponibles en Ollama."""
        try:
            with urllib.request.urlopen(f"{self._ollama_url}/api/tags", timeout=3) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except Exception:
            return set()

        models = payload.get("models", []) if isinstance(payload, dict) else []
        return {
            model.get("name")
            for model in models
            if isinstance(model, dict) and model.get("name")
        }


    def _require_model(self, model_name: str, purpose: str):
        """Falla con un error controlado si el modelo no está instalado."""
        available_models = self._available_ollama_models()
        
        # 1. Coincidencia exacta (ej: 'deepseek-r1:8b' == 'deepseek-r1:8b')
        if model_name in available_models:
            return

        # 2. Manejo de alias automáticos de Ollama (ej: 'modelo' -> 'modelo:latest')
        if ":" not in model_name and f"{model_name}:latest" in available_models:
            return

        # Si llegamos aquí, no encontramos el modelo exacto que el sistema intentará invocar.
        # Esto previene fallos 404 ocultos cuando se tiene una versión diferente (ej: 14b en vez de 8b).
        raise ModelDependencyError(model_name=model_name, purpose=purpose)

    def get_missing_models(self) -> list[dict]:
        """Retorna la lista de TODOS los modelos requeridos que no están en Ollama."""
        available = self._available_ollama_models()
        missing = []

        required = [
            (
                self._embed_model_name,
                "Este modelo se encarga de generar los vectores semánticos de los documentos legales",
            ),
            (
                self._llm_model_name,
                "Este modelo se encarga de generar la respuesta final con base en el contexto recuperado",
            ),
        ]

        for model_name, purpose in required:
            if model_name in available:
                continue
            if ":" not in model_name and f"{model_name}:latest" in available:
                continue
            missing.append({"model": model_name, "purpose": purpose})

        return missing

    @property
    def vector_store(self) -> Chroma | None:
        """Carga la base de datos vectorial de forma diferida (lazy loading)."""
        if self._vector_store is None and os.path.exists(_CHROMA_DIR):
            self._vector_store = Chroma(
                persist_directory=_CHROMA_DIR,
                embedding_function=self.embeddings,
            )
        return self._vector_store

    @staticmethod
    def _load_documents(file_path: Path):
        """Carga documentos desde un archivo de texto o PDF."""
        suffix = file_path.suffix.lower()
        if suffix == ".pdf":
            loader = PyPDFLoader(str(file_path))
        elif suffix in (".txt", ".md"):
            loader = TextLoader(str(file_path), encoding="utf-8")
        else:
            return []
        return loader.load()

    def _default_seed_files(self) -> list[Path]:
        """Obtiene los archivos legales por defecto desde la carpeta data."""
        if not _DATA_DIR.exists():
            return []

        files = [
            path
            for path in _DATA_DIR.iterdir()
            if path.is_file() and path.suffix.lower() in _SUPPORTED_EXTENSIONS
        ]
        return sorted(files)

    def _bootstrap_default_data(self) -> bool:
        """Indexa automáticamente el corpus base si no hay documentos en Chroma."""
        if not self._bootstrap_enabled:
            return False

        self._require_model(
            self._embed_model_name,
            "transformar los documentos legales en vectores para poder buscarlos por significado",
        )

        files = self._default_seed_files()
        if not files:
            return False

        all_documents = []
        for file_path in files:
            all_documents.extend(self._load_documents(file_path))

        if not all_documents:
            return False

        splitter = RecursiveCharacterTextSplitter(
            chunk_size=1600,
            chunk_overlap=200,
            separators=[
                "\nARTÍCULO", "\nArtículo", "\nArt.",
                "\nTÍTULO", "\nTítulo",
                "\nLIBRO", "\nLibro",
                "\n\n", "\n", " ", ""
            ]
        )
        splits = splitter.split_documents(all_documents)
        if not splits:
            return False

        self._vector_store = Chroma.from_documents(
            documents=splits,
            embedding=self.embeddings,
            persist_directory=_CHROMA_DIR,
        )
        return True

    def _ensure_seeded_vector_store(self):
        """Garantiza que exista una base vectorial con contenido por defecto."""
        vs = self.vector_store
        if vs and vs._collection.count() > 0:
            return

        self._bootstrap_default_data()


    def ingest_file(self, file_path: str) -> str:
        """
        Procesa e indexa un archivo legal (PDF o TXT) en la base de datos vectorial.

        Args:
            file_path: Ruta absoluta al archivo a procesar.

        Returns:
            Mensaje de éxito o error.
        """
        file = Path(file_path)
        if file.suffix.lower() not in _SUPPORTED_EXTENSIONS:
            return "Formato de archivo no soportado. Usa .pdf, .txt o .md"

        self._require_model(
            self._embed_model_name,
            "convertir el archivo en vectores y agregarlo a la memoria semántica del sistema",
        )

        documents = self._load_documents(file)
        splitter = RecursiveCharacterTextSplitter(
            chunk_size=1600,
            chunk_overlap=200,
            separators=[
                "\nARTÍCULO", "\nArtículo", "\nArt.",
                "\nTÍTULO", "\nTítulo",
                "\nLIBRO", "\nLibro",
                "\n\n", "\n", " ", ""
            ]
        )
        splits = splitter.split_documents(documents)

        vs = self.vector_store
        if vs and vs._collection.count() > 0:
            vs.add_documents(splits)
            self._vector_store = vs
        else:
            self._vector_store = Chroma.from_documents(
                documents=splits,
                embedding=self.embeddings,
                persist_directory=_CHROMA_DIR,
            )


        filename = os.path.basename(file_path)
        return f"Éxito: Se indexaron {len(splits)} fragmentos del archivo '{filename}'."

    # --- Documentos privados por usuario ------------------------------------

    @staticmethod
    def private_collection_name(user_id) -> str:
        """Nombre estable de la colección Chroma aislada de un usuario."""
        return f"private_user_{user_id}"

    def _private_vector_store(self, user_id) -> Chroma:
        return Chroma(
            collection_name=self.private_collection_name(user_id),
            persist_directory=_CHROMA_DIR,
            embedding_function=self.embeddings,
        )

    def ingest_private_file(
        self,
        file_path: str,
        user_id,
        document_id,
        document_name: str | None = None,
    ) -> int:
        """Indexa un documento en la colección privada del usuario.

        Devuelve la cantidad de fragmentos indexados. No toca el corpus común.
        """
        file = Path(file_path)
        if file.suffix.lower() not in _SUPPORTED_EXTENSIONS:
            raise ValueError("Formato de archivo no soportado. Usa .pdf, .txt o .md")

        self._require_model(
            self._embed_model_name,
            "convertir tu documento privado en vectores para poder consultarlo",
        )

        documents = self._load_documents(file)
        if not documents:
            raise ValueError("El documento no contiene texto legible.")

        splitter = RecursiveCharacterTextSplitter(
            chunk_size=1200,
            chunk_overlap=180,
            separators=[
                "\nARTÍCULO", "\nArtículo", "\nArt.",
                "\nTÍTULO", "\nTítulo",
                "\nLIBRO", "\nLibro",
                "\n\n", "\n", " ", "" ,
            ],
        )
        splits = splitter.split_documents(documents)
        if not splits:
            raise ValueError("No se pudieron extraer fragmentos del documento.")

        for split in splits:
            split.metadata = {
                **(split.metadata or {}),
                "scope": "private",
                "user_id": str(user_id),
                "document_id": str(document_id),
                "document_name": document_name or file.name,
            }

        store = self._private_vector_store(user_id)
        store.add_documents(splits)
        return len(splits)

    def delete_private_document(self, user_id, document_id) -> int:
        """Elimina de Chroma todos los fragmentos de un documento privado."""
        store = self._private_vector_store(user_id)
        try:
            payload = store.get(where={"document_id": str(document_id)})
        except Exception:
            return 0

        ids = payload.get("ids") or []
        if ids:
            store.delete(ids=ids)
        return len(ids)

    @staticmethod
    def _classify_query(question: str) -> str | None:
        """Clasifica la consulta. Si es saludo/small talk, devuelve respuesta directa. None si va a RAG."""
        q = question.strip()

        for pattern in _GREETING_PATTERNS:
            match = pattern.search(q)
            if not match:
                continue

            matched = match.group(1).lower() if match.lastindex else match.group(0).lower()

            about_keywords = ["quién eres", "quien eres", "qué eres", "que eres",
                              "qué puedes hacer", "que puedes hacer", "cómo funcionas",
                              "como funcionas", "para qué sirves", "para que sirves",
                              "preséntate", "presentate", "dime quién eres"]
            if any(kw in matched for kw in about_keywords):
                return _ABOUT_RESPONSE

            thanks_keywords = ["gracias", "te agradezco", "se agradece"]
            if any(kw in matched for kw in thanks_keywords):
                return random.choice(_THANKS_RESPONSES)

            farewell_keywords = ["chao", "adiós", "adios", "hasta luego", "nos vemos",
                                 "bye", "goodbye", "hasta pronto", "cuidate", "cuídese"]
            if any(kw in matched for kw in farewell_keywords):
                return random.choice(_THANKS_RESPONSES)

            return random.choice(_GREETING_RESPONSES)

        return None






    def query(self, question: str, chat_history: list | None = None) -> str:
        """Compatibilidad: devuelve solo el texto de la respuesta."""
        return self.query_with_sources(question, chat_history=chat_history)["answer"]

    def query_with_sources(
        self,
        question: str,
        chat_history: list | None = None,
        private_collection: str | None = None,
        study_mode: bool = False,
        guided: bool = False,
        corpus_metadata: dict | None = None,
    ) -> dict:
        """Consulta el RAG y devuelve la respuesta junto con sus fuentes.

        Args:
            question: Pregunta en lenguaje natural.
            chat_history: Mensajes previos de LangChain.
            private_collection: Colección Chroma privada del usuario, si tiene documentos.
            study_mode: Añade explicaciones didácticas y preguntas de repaso.
            guided: Estructura la respuesta como análisis guiado de un caso.
            corpus_metadata: Metadatos de vigencia por nombre de archivo.

        Returns:
            dict con ``answer`` (str), ``sources`` (list[dict]) y ``next_steps`` (list[str]).
        """
        chat_history = chat_history or []
        corpus_metadata = corpus_metadata or {}

        # 0. Detectar saludos/small talk antes de invocar RAG
        greeting_response = self._classify_query(question)
        if greeting_response:
            return {"answer": greeting_response, "sources": [], "next_steps": []}

        # 1. Verificar si Ollama está corriendo
        if not self._is_ollama_running():
            return {
                "answer": (
                    "⚠️ El servidor de Ollama no responde. "
                    "Asegúrate de que Ollama esté abierto y corriendo en tu equipo."
                ),
                "sources": [],
                "next_steps": [],
            }

        self._require_model(
            self._embed_model_name,
            "crear y consultar la memoria semántica de los documentos legales",
        )
        self._require_model(
            self._llm_model_name,
            "redactar la respuesta final con base en el contexto recuperado",
        )

        self._ensure_seeded_vector_store()

        common_store = self.vector_store
        common_count = common_store._collection.count() if common_store else 0

        private_store = None
        private_count = 0
        if private_collection:
            try:
                private_store = Chroma(
                    collection_name=private_collection,
                    persist_directory=_CHROMA_DIR,
                    embedding_function=self.embeddings,
                )
                private_count = private_store._collection.count()
            except Exception:
                private_store = None
                private_count = 0

        if common_count == 0 and private_count == 0:
            return {
                "answer": (
                    "📚 No tengo leyes en mi base de conocimiento todavía. "
                    "Agrega documentos al corpus o sube un documento privado para consultarlo."
                ),
                "sources": [],
                "next_steps": [],
            }

        # Limitar historial a los últimos 4 turnos (2 exchanges) para no saturar el contexto
        MAX_HISTORY_TURNS = 4
        trimmed_history = (
            chat_history[-MAX_HISTORY_TURNS:]
            if len(chat_history) > MAX_HISTORY_TURNS
            else chat_history
        )

        # --- Paso 1: Reformular la pregunta si hay historial ---
        contextualize_prompt = ChatPromptTemplate.from_messages([
            ("system", _CONTEXTUALIZE_PROMPT),
            MessagesPlaceholder("chat_history"),
            ("human", "{input}"),
        ])
        contextualize_chain = contextualize_prompt | self.llm | StrOutputParser()

        search_query = question
        if trimmed_history:
            try:
                search_query = contextualize_chain.invoke({
                    "input": question,
                    "chat_history": trimmed_history,
                })
            except Exception:
                search_query = question

        # --- Paso 2: Recuperar documentos del corpus y de la colección privada ---
        docs = []
        if common_count:
            common_retriever = common_store.as_retriever(
                search_type="mmr",
                search_kwargs={"k": 8, "fetch_k": 20, "lambda_mult": 0.5},
            )
            docs.extend(common_retriever.invoke(search_query))

        if private_store and private_count:
            private_retriever = private_store.as_retriever(
                search_type="mmr",
                search_kwargs={"k": 4, "fetch_k": 12, "lambda_mult": 0.5},
            )
            docs.extend(private_retriever.invoke(search_query))

        # Eliminar duplicados conservando el orden de relevancia.
        unique_docs = []
        seen = set()
        for doc in docs:
            key = (doc.page_content or "").strip()[:280]
            if key and key not in seen:
                seen.add(key)
                unique_docs.append(doc)
        docs = unique_docs[:10]

        if not docs:
            return {
                "answer": (
                    "No encontré fragmentos legales suficientemente relacionados con tu consulta. "
                    "Intenta precisar el problema o agrega el documento que corresponda."
                ),
                "sources": [],
                "next_steps": [],
            }

        # --- Paso 3: Responder con el contexto recuperado ---
        system_prompt = _SYSTEM_PROMPT
        if guided:
            system_prompt += _GUIDED_PROMPT_ADDENDUM
        if study_mode:
            system_prompt += _STUDY_PROMPT_ADDENDUM

        qa_prompt = ChatPromptTemplate.from_messages([
            ("system", system_prompt),
            MessagesPlaceholder("chat_history"),
            ("human", "{input}"),
        ])
        qa_chain = qa_prompt | self.llm | StrOutputParser()

        answer = qa_chain.invoke({
            "context": self._format_docs(docs, corpus_metadata),
            "input": question,
            "chat_history": trimmed_history,
        })

        return {
            "answer": answer,
            "sources": self._extract_sources(docs, corpus_metadata),
            "next_steps": self._extract_next_steps(answer),
        }







    @staticmethod
    def _document_label(doc) -> str:
        metadata = doc.metadata or {}
        raw_name = metadata.get("document_name") or metadata.get("source") or "Documento"
        return os.path.basename(str(raw_name))

    @classmethod
    def _format_docs(cls, docs, corpus_metadata: dict | None = None) -> str:
        """Formatea los documentos con una etiqueta numerada para poder citarlos."""
        corpus_metadata = corpus_metadata or {}
        blocks = []
        for index, doc in enumerate(docs, start=1):
            metadata = doc.metadata or {}
            page = metadata.get("page")
            page_label = ""
            if isinstance(page, int):
                page_label = f", pág. {page + 1}"
            elif isinstance(page, str) and page.isdigit():
                page_label = f", pág. {int(page) + 1}"

            label = cls._document_label(doc)
            article = metadata.get("article")
            article_label = f" · Art. {article}" if article else ""
            vigencia_label = ""
            if metadata.get("scope", "corpus") != "private":
                meta = corpus_metadata.get(label) or {}
                vigencia_parts = []
                if meta.get("status_label"):
                    vigencia_parts.append(meta["status_label"])
                if meta.get("effective_from"):
                    vigencia_parts.append(f"desde {meta['effective_from']}")
                if meta.get("effective_until"):
                    vigencia_parts.append(f"hasta {meta['effective_until']}")
                if meta.get("version"):
                    vigencia_parts.append(f"versión {meta['version']}")
                vigencia_label = (
                    f" · vigencia: {', '.join(vigencia_parts)}"
                    if vigencia_parts
                    else " · vigencia: no registrada"
                )

            blocks.append(
                f"[Fuente {index}: {label}{article_label}{page_label}{vigencia_label}]\n{doc.page_content}"
            )
        return "\n\n".join(blocks)

    @classmethod
    def _extract_sources(cls, docs, corpus_metadata: dict | None = None) -> list[dict]:
        """Convierte los documentos recuperados en fuentes serializables y sin rutas locales."""
        sources = []
        seen = set()
        corpus_metadata = corpus_metadata or {}

        for doc in docs:
            metadata = doc.metadata or {}
            page = metadata.get("page")
            page_number = None
            if isinstance(page, int):
                page_number = page + 1
            elif isinstance(page, str) and page.isdigit():
                page_number = int(page) + 1

            excerpt = re.sub(r"\s+", " ", doc.page_content or "").strip()
            if not excerpt:
                continue

            label = cls._document_label(doc)
            key = (label, page_number, excerpt[:160])
            if key in seen:
                continue
            seen.add(key)

            raw_date = (
                metadata.get("vigencia")
                or metadata.get("fecha")
                or metadata.get("date")
                or metadata.get("updated_at")
            )
            meta = corpus_metadata.get(label) or {}
            effective_from = meta.get("effective_from")
            effective_until = meta.get("effective_until")

            sources.append({
                "id": f"src-{len(sources) + 1}",
                "document": label,
                "page": page_number,
                "excerpt": excerpt[:420] + ("…" if len(excerpt) > 420 else ""),
                "scope": metadata.get("scope", "corpus"),
                "date": str(raw_date or effective_from) if (raw_date or effective_from) else None,
                "article": metadata.get("article"),
                "status": meta.get("status"),
                "statusLabel": meta.get("status_label"),
                "version": meta.get("version"),
                "effectiveFrom": effective_from,
                "effectiveUntil": effective_until,
            })

        return sources

    @staticmethod
    def _extract_next_steps(answer: str) -> list[str]:
        """Extrae la lista de acciones de la sección "Próximos pasos" de la respuesta."""
        if not answer:
            return []

        heading = re.search(
            r"(?im)^(?:#{1,4}\s*)?(?:\*\*)?\s*"
            r"(?:pr[oó]ximos pasos|siguientes pasos|plan de acci[oó]n)"
            r"\s*(?:\*\*)?\s*$",
            answer,
        )
        if not heading:
            return []

        block = answer[heading.end():]
        next_heading = re.search(r"(?m)^#{2,4}\s+\S", block)
        if next_heading:
            block = block[:next_heading.start()]

        steps = []
        for raw_line in block.splitlines():
            line = raw_line.strip()
            match = re.match(r"^(?:[-*•]|\d+[.)])\s+(.+)$", line)
            if not match:
                continue
            step = re.sub(r"\*\*(.+?)\*\*", r"\1", match.group(1)).strip()
            step = re.sub(r"^\[[ xX]\]\s*", "", step)
            if step:
                steps.append(step)

        return steps[:6]

    @staticmethod
    def _transcript(messages, max_chars: int = 14000) -> str:
        """Convierte mensajes serializables en una transcripción legible y acotada."""
        lines = []
        for message in messages:
            role = message.get("role")
            label = "Usuario" if role == "user" else "Sententia"
            content = re.sub(r"\s+", " ", message.get("content") or "").strip()
            if content:
                lines.append(f"{label}: {content}")

        transcript = "\n\n".join(lines)
        if len(transcript) > max_chars:
            transcript = transcript[-max_chars:]
            transcript = "…(transcripción recortada)\n\n" + transcript
        return transcript or "(sin mensajes)"

    @staticmethod
    def _sources_text(sources) -> str:
        if not sources:
            return "(la conversación no registró fuentes)"
        lines = []
        for index, source in enumerate(sources, start=1):
            page = f", pág. {source['page']}" if source.get("page") else ""
            status = source.get("statusLabel") or source.get("status") or "vigencia no registrada"
            lines.append(
                f"{index}. {source.get('document', 'Documento')}{page} · {status}"
            )
        return "\n".join(lines)

    def _fallback_summary(self, messages, sources, title: str) -> str:
        """Resumen determinista cuando el LLM no está disponible."""
        user_messages = [
            message.get("content", "").strip()
            for message in messages
            if message.get("role") == "user" and message.get("content", "").strip()
        ]
        assistant_messages = [
            message.get("content", "").strip()
            for message in messages
            if message.get("role") == "assistant" and message.get("content", "").strip()
        ]

        lines = [
            "# Resumen de consulta legal",
            "",
            "## Datos de la consulta",
            "",
            f"- **Título:** {title}",
            f"- **Consultas registradas:** {len(user_messages)}",
            "",
            "## Hechos y pretensiones",
            "",
        ]
        if user_messages:
            for index, content in enumerate(user_messages, start=1):
                lines.append(f"**Consulta {index}.** {content[:900]}")
                lines.append("")
        else:
            lines.append("No hay consultas registradas en la conversación.")
            lines.append("")

        lines.extend(["## Normativa y fuentes citadas", ""])
        lines.append(self._sources_text(sources))
        lines.extend(["", "## Análisis", ""])
        if assistant_messages:
            last_answer = re.sub(r"\s+", " ", assistant_messages[-1]).strip()
            lines.append(last_answer[:1800])
        else:
            lines.append("No hay respuestas del asistente para resumir.")
        lines.extend([
            "",
            "## Preguntas abiertas",
            "",
            "- Verificar la vigencia y aplicabilidad de las normas citadas en la fuente oficial.",
            "- Confirmar los hechos, fechas y documentos que no constan en la conversación.",
            "",
            "## Próximos pasos",
            "",
            "1. Revisar las fuentes citadas y su vigencia.",
            "2. Completar los antecedentes y documentos faltantes.",
            "3. Evaluar la vía procesal o administrativa con un profesional.",
            "",
            "## Advertencia",
            "",
            "Resumen preparado con IA. No reemplaza la revisión de un abogado o abogada. "
            "La vigencia de las normas debe verificarse en la fuente oficial.",
        ])
        return "\n".join(lines)

    def summarize_conversation(self, messages, sources, title: str = "Consulta legal") -> dict:
        """Genera un resumen exportable para revisión profesional."""
        transcript = self._transcript(messages)
        sources_text = self._sources_text(sources)

        try:
            if not self._is_ollama_running():
                raise RuntimeError("Ollama no disponible")
            self._require_model(
                self._llm_model_name,
                "redactar el resumen de la consulta para revisión profesional",
            )
            prompt = _SUMMARY_PROMPT.format(
                transcript=transcript,
                sources=sources_text,
            )
            response = self.llm.invoke(prompt)
            markdown = (getattr(response, "content", "") or "").strip()
            if not markdown:
                raise RuntimeError("El modelo no devolvió un resumen")
            return {"markdown": markdown, "used_llm": True}
        except Exception:
            return {
                "markdown": self._fallback_summary(messages, sources, title),
                "used_llm": False,
            }

    def _fallback_draft(
        self,
        document_type: str,
        instructions: str,
        messages,
        sources,
        title: str,
    ) -> str:
        """Borrador base cuando el LLM no está disponible."""
        type_label = _DRAFT_TYPE_LABELS.get(document_type, "Documento legal")
        user_messages = [
            message.get("content", "").strip()
            for message in messages
            if message.get("role") == "user" and message.get("content", "").strip()
        ]
        hechos = "\n".join(f"- {content[:600]}" for content in user_messages) or "- [COMPLETAR: hechos del caso]"

        return "\n".join([
            f"# {type_label}",
            "",
            f"**Caso:** {title}",
            "",
            "## Antecedentes",
            "",
            hechos,
            "",
            "## Fundamentos de derecho",
            "",
            self._sources_text(sources),
            "",
            "## Solicitud",
            "",
            "[COMPLETAR: petitorio o solicitud concreta, tribunal o autoridad destinataria]",
            "",
            "## Observaciones",
            "",
            instructions or "[COMPLETAR: instrucciones adicionales]",
            "",
            "---",
            "",
            "Borrador generado con IA. Requiere revisión y firma de un profesional del derecho.",
        ])

    def generate_draft(
        self,
        document_type: str,
        instructions: str,
        messages,
        sources,
        title: str = "Consulta legal",
    ) -> dict:
        """Genera un borrador legal a partir de la conversación y sus fuentes."""
        type_label = _DRAFT_TYPE_LABELS.get(document_type, "Documento legal")
        transcript = self._transcript(messages)
        sources_text = self._sources_text(sources)

        try:
            if not self._is_ollama_running():
                raise RuntimeError("Ollama no disponible")
            self._require_model(
                self._llm_model_name,
                "redactar el borrador del documento legal",
            )
            prompt = _DRAFT_PROMPT.format(
                document_type=type_label,
                instructions=instructions or "(sin instrucciones adicionales)",
                transcript=transcript,
                sources=sources_text,
            )
            response = self.llm.invoke(prompt)
            markdown = (getattr(response, "content", "") or "").strip()
            if not markdown:
                raise RuntimeError("El modelo no devolvió un borrador")
            return {"markdown": markdown, "used_llm": True}
        except Exception:
            return {
                "markdown": self._fallback_draft(
                    document_type,
                    instructions,
                    messages,
                    sources,
                    title,
                ),
                "used_llm": False,
            }

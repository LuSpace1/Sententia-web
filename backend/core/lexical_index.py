"""Índice léxico de artículos sobre SQLite FTS5.

La búsqueda densa de Chroma resuelve la similitud semántica, pero no siempre
prioriza la coincidencia exacta de una referencia legal ("Artículo 160 del
Código del Trabajo"). Este módulo construye un índice auxiliar directamente
desde los PDFs, con chunks que comienzan en el encabezado de cada artículo y
metadatos de documento, página y número de artículo.

El índice se usa para *lookup exacto* de artículos, no para reemplazar la
recuperación semántica. Así se evita el ruido típico de BM25 sobre páginas de
índice, footnotes y referencias cruzadas.
"""

from __future__ import annotations

import hashlib
import re
import sqlite3
import unicodedata
from contextlib import contextmanager
from pathlib import Path

from langchain_community.document_loaders import PyPDFLoader, TextLoader
from langchain_core.documents import Document

_TOKEN_RE = re.compile(r"[a-z0-9]+")
_ARTICLE_HEADING_RE = re.compile(
    r"^(?:Art\.|Artículo|ARTÍCULO)\s*"
    r"(\d{1,4}[º°]?(?:\s*(?:bis|ter|qu[aá]ter))?)",
    re.IGNORECASE | re.MULTILINE,
)
_ARTICLE_QUERY_RE = re.compile(
    r"(?:Art\.|Artículo|ARTÍCULO)\s*"
    r"(\d{1,4}[º°]?(?:\s*(?:bis|ter|qu[aá]ter))?)",
    re.IGNORECASE,
)
_STRICT_HEADING_TEMPLATE = r"^(?:Art\.|Artículo|ARTÍCULO)\s*{number}\b"
_INDEX_PAGE_MARKERS = ("ÍNDICE TEMÁTICO", "ÍNDICE ANALÍTICO")

_STOPWORDS = {
    "a", "al", "algo", "algun", "alguna", "algunas", "alguno", "algunos",
    "ante", "antes", "como", "con", "contra", "cual", "cuales", "cuando",
    "cuanta", "cuantas", "cuanto", "cuantos", "de", "del", "desde", "donde",
    "dos", "el", "ella", "ellas", "ellos", "en", "entre", "era", "es", "esa",
    "esas", "ese", "eso", "esos", "esta", "estas", "este", "esto", "estos",
    "fue", "ha", "hasta", "hay", "la", "las", "le", "les", "lo", "los", "mas",
    "me", "mi", "mis", "mucho", "muy", "no", "nos", "o", "para", "pero",
    "poco", "por", "porque", "puede", "pueden", "que", "quien", "se", "segun",
    "ser", "si", "sin", "sobre", "son", "su", "sus", "te", "tiene", "tienen",
    "tu", "tus", "u", "un", "una", "unas", "uno", "unos", "y", "ya",
}

# Nombres de archivo del corpus. Se usan solo como pista para desambiguar.
CODE_HINTS = {
    "codigo del trabajo": "Codigo_del_Trabajo.pdf",
    "codigo civil": "Codigo_Civil.pdf",
    "codigo penal": "Codigo_Penal.pdf",
    "codigo procesal penal": "Codigo_Procesal_Penal.pdf",
    "codigo de procedimiento civil": "Codigo_de_Procedimiento_Civil.pdf",
    "codigo de comercio": "Codigo_de_Comercio.pdf",
    "codigo tributario": "Codigo_Tributario.pdf",
    "codigo sanitario": "Codigo_Sanitario.pdf",
    "codigo de mineria": "Codigo_de_Mineria.pdf",
    "codigo organico de tribunales": "Codigo_Organico_de_Tribunales.pdf",
    "constitucion": "Constitucion_Chile.pdf",
}


def normalize_text(text: str) -> str:
    """Minúsculas y sin tildes, para que ``días`` y ``dias`` coincidan."""
    decomposed = unicodedata.normalize("NFD", (text or "").lower())
    return "".join(
        character for character in decomposed
        if unicodedata.category(character) != "Mn"
    )


def query_terms(query: str) -> list[str]:
    """Extrae términos útiles y expande sinónimos jurídicos básicos."""
    terms = []
    for token in _TOKEN_RE.findall(normalize_text(query)):
        if token in _STOPWORDS:
            continue
        if len(token) < 2 and not token.isdigit():
            continue
        terms.append(token)

    expanded = []
    for term in terms:
        expanded.append(term)
        if term in {"articulo", "articulos"}:
            expanded.append("art")
    return list(dict.fromkeys(expanded))


def normalize_article(value: str) -> str:
    """Normaliza '160 bis', '160°' o '160.' a una clave estable."""
    cleaned = normalize_text(value)
    cleaned = cleaned.replace("º", "").replace("°", "")
    cleaned = re.sub(r"[.,;:]+$", "", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def detect_document_hint(query: str) -> str | None:
    """Detecta el código mencionado en la consulta, si lo hay."""
    normalized = normalize_text(query)
    for phrase, filename in sorted(
        CODE_HINTS.items(),
        key=lambda item: len(item[0]),
        reverse=True,
    ):
        if phrase in normalized:
            return filename
    return None


def extract_article_numbers(query: str) -> list[str]:
    """Extrae las referencias 'Art. N' / 'Artículo N' de la consulta."""
    numbers = []
    for match in _ARTICLE_QUERY_RE.finditer(query or ""):
        number = normalize_article(match.group(1))
        if number and number not in numbers:
            numbers.append(number)
    return numbers


class LexicalIndex:
    """Índice FTS5 persistente para artículos y fragmentos privados."""

    def __init__(self, path: str | Path):
        self.path = Path(path)
        self.enabled = True
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with self._connection() as connection:
                connection.execute("PRAGMA journal_mode=WAL")
                self._ensure_schema(connection)
        except (sqlite3.OperationalError, OSError):
            # FTS5 no disponible o carpeta no escribible: el sistema sigue
            # funcionando solo con la búsqueda densa.
            self.enabled = False

    @staticmethod
    def _ensure_schema(connection: sqlite3.Connection) -> None:
        columns = {
            row[1]
            for row in connection.execute("PRAGMA table_info(chunks)").fetchall()
        }
        if columns and {"chunk_id", "article"} - columns:
            # Esquema anterior (experimental): se reconstruye.
            connection.execute("DROP TABLE chunks")

        connection.execute(
            """
            CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING fts5(
                chunk_id UNINDEXED,
                content,
                lead,
                document UNINDEXED,
                page UNINDEXED,
                article UNINDEXED,
                scope UNINDEXED,
                user_id UNINDEXED,
                document_id UNINDEXED,
                tokenize='unicode61 remove_diacritics 2'
            )
            """
        )

    @contextmanager
    def _connection(self):
        connection = sqlite3.connect(self.path, timeout=5)
        try:
            yield connection
            connection.commit()
        finally:
            connection.close()

    @staticmethod
    def _chunk_id(document: str, scope: str, user_id, content: str) -> str:
        payload = f"{document}|{scope}|{user_id or ''}|{content}"
        return hashlib.sha1(payload.encode("utf-8")).hexdigest()

    def add_documents(
        self,
        documents,
        scope: str = "corpus",
        user_id=None,
        document_id=None,
        replace: bool = True,
    ) -> int:
        """Inserta o reemplaza fragmentos genéricos (documentos privados)."""
        if not self.enabled:
            return 0

        rows = []
        for document in documents:
            content = (document.page_content or "").strip()
            if not content:
                continue

            metadata = document.metadata or {}
            raw_name = (
                metadata.get("document_name")
                or metadata.get("source")
                or "Documento"
            )
            document_name = Path(str(raw_name)).name
            row_scope = str(metadata.get("scope") or scope)
            row_user = metadata.get("user_id", user_id)
            row_document = metadata.get("document_id", document_id)
            row_article = metadata.get("article")
            raw_page = metadata.get("page")
            try:
                page_number = int(raw_page) if raw_page is not None else None
            except (TypeError, ValueError):
                page_number = None

            rows.append((
                self._chunk_id(document_name, row_scope, row_user, content),
                content,
                content[:400],
                document_name,
                page_number,
                None if row_article is None else normalize_article(str(row_article)),
                row_scope,
                None if row_user is None else str(row_user),
                None if row_document is None else str(row_document),
            ))

        if not rows:
            return 0

        with self._connection() as connection:
            if replace:
                connection.executemany(
                    "DELETE FROM chunks WHERE chunk_id = ?",
                    [(row[0],) for row in rows],
                )
            connection.executemany(
                """
                INSERT INTO chunks(
                    chunk_id, content, lead, document, page, article,
                    scope, user_id, document_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                rows,
            )
        return len(rows)

    @staticmethod
    def _clean_page_text(text: str) -> str:
        text = re.sub(r"[ \t]+", " ", text or "")
        text = re.sub(r"\n{3,}", "\n\n", text)
        # Los PDFs suelen traer "Art. 67." en medio de una línea.
        return re.sub(
            r"(?<!^)(?<!\n)\s*(?=(?:Art\.|Artículo|ARTÍCULO)\s*\d)",
            "\n",
            text,
        )

    @classmethod
    def _article_documents(
        cls,
        page: Document,
        document_name: str,
        max_chars: int = 1200,
    ) -> list[Document]:
        """Divide una página en chunks que comienzan en cada artículo."""
        text = cls._clean_page_text(page.page_content)
        if any(marker in text for marker in _INDEX_PAGE_MARKERS):
            return []

        page_number = (page.metadata or {}).get("page")
        matches = list(_ARTICLE_HEADING_RE.finditer(text))
        chunks: list[Document] = []

        if not matches:
            for offset in range(0, len(text), max_chars):
                piece = text[offset:offset + max_chars].strip()
                if piece:
                    chunks.append(Document(
                        page_content=piece,
                        metadata={
                            "document_name": document_name,
                            "page": page_number,
                            "scope": "corpus",
                        },
                    ))
            return chunks

        for index, match in enumerate(matches):
            end = matches[index + 1].start() if index + 1 < len(matches) else len(text)
            body = text[match.start():end].strip()
            if len(body) < 40:
                continue

            article = normalize_article(match.group(1))
            for offset in range(0, len(body), max_chars):
                piece = body[offset:offset + max_chars].strip()
                if not piece:
                    continue
                chunks.append(Document(
                    page_content=piece,
                    metadata={
                        "document_name": document_name,
                        "page": page_number,
                        "article": article,
                        "scope": "corpus",
                    },
                ))

        return chunks

    def build_from_documents(
        self,
        pages,
        scope: str = "corpus",
        clear: bool = True,
        batch_size: int = 500,
    ) -> int:
        """Construye el índice a partir de páginas ya cargadas."""
        if not self.enabled:
            return 0

        if clear:
            with self._connection() as connection:
                connection.execute("DELETE FROM chunks WHERE scope = ?", (scope,))

        total = 0
        batch: list[Document] = []
        replace = not clear
        for page in pages:
            metadata = page.metadata or {}
            raw_name = metadata.get("document_name") or metadata.get("source") or "Documento"
            document_name = Path(str(raw_name)).name
            batch.extend(self._article_documents(page, document_name))

            if len(batch) >= batch_size:
                total += self.add_documents(batch, scope=scope, replace=replace)
                batch = []

        if batch:
            total += self.add_documents(batch, scope=scope, replace=replace)
        return total

    def build_from_files(self, paths, scope: str = "corpus", clear: bool = True) -> int:
        """Construye el índice desde PDFs/TXT/MD del corpus."""
        if not self.enabled:
            return 0

        pages = []
        for path in paths:
            file_path = Path(path)
            suffix = file_path.suffix.lower()
            if suffix == ".pdf":
                loader = PyPDFLoader(str(file_path))
            elif suffix in (".txt", ".md"):
                loader = TextLoader(str(file_path), encoding="utf-8")
            else:
                continue
            pages.extend(loader.load())

        return self.build_from_documents(pages, scope=scope, clear=clear)

    def build_from_store(self, store, scope: str = "corpus", batch_size: int = 500) -> int:
        """Fallback: indexa los chunks ya existentes en Chroma, sin dividir."""
        if not self.enabled:
            return 0

        with self._connection() as connection:
            connection.execute("DELETE FROM chunks WHERE scope = ?", (scope,))

        total = 0
        offset = 0
        while True:
            payload = store.get(
                include=["documents", "metadatas"],
                limit=batch_size,
                offset=offset,
            )
            documents = payload.get("documents") or []
            if not documents:
                break

            metadatas = payload.get("metadatas") or []
            batch = [
                Document(page_content=text, metadata=metadata or {})
                for text, metadata in zip(documents, metadatas)
            ]
            total += self.add_documents(batch, scope=scope, replace=False)
            offset += len(documents)
            if len(documents) < batch_size:
                break

        return total

    def lookup_article(
        self,
        article_number: str,
        document_hint: str | None = None,
        limit: int = 3,
    ) -> list[Document]:
        """Busca el texto de un artículo concreto, priorizando su encabezado.

        Se descartan las referencias cruzadas (que suelen empezar en minúscula
        con "artículo N") y las páginas de índice.
        """
        if not self.enabled:
            return []

        article = normalize_article(article_number)
        if not article:
            return []

        strict = re.compile(
            _STRICT_HEADING_TEMPLATE.format(number=re.escape(article))
        )

        def fetch(document_filter: str | None) -> list[tuple]:
            sql = (
                "SELECT content, document, page, article FROM chunks "
                "WHERE scope = 'corpus' AND (article = ? OR article LIKE ?) "
                "AND (content LIKE 'Art.%' OR content LIKE 'Artículo%' "
                "OR content LIKE 'ARTÍCULO%' OR content LIKE 'ARTICULO%')"
            )
            params: list = [article, f"{article} %"]
            if document_filter:
                sql += " AND document = ?"
                params.append(document_filter)
            sql += " ORDER BY length(content) ASC LIMIT 50"
            with self._connection() as connection:
                return connection.execute(sql, params).fetchall()

        rows = fetch(document_hint) if document_hint else []
        if not rows:
            rows = fetch(None)

        matches = []
        for content, document, page, stored_article in rows:
            if not strict.match(content.lstrip()):
                continue
            if "DEROGADO" in content[:120].upper():
                continue
            matches.append(Document(
                page_content=content,
                metadata={
                    "document_name": document,
                    "page": page,
                    "article": stored_article,
                    "scope": "corpus",
                    "lookup": "article",
                },
            ))
            if len(matches) >= limit:
                break

        return matches

    def search(
        self,
        query: str,
        limit: int = 20,
        scope: str | None = None,
        user_id=None,
        document_id=None,
    ) -> list[Document]:
        """Búsqueda BM25 general (experimental; no se usa en el chat)."""
        if not self.enabled:
            return []

        terms = query_terms(query)
        if not terms:
            return []

        match_query = " OR ".join(f'"{term}"' for term in terms)
        sql = (
            "SELECT content, document, page, article, scope, user_id, "
            "document_id, bm25(chunks) AS rank "
            "FROM chunks WHERE chunks MATCH ?"
        )
        params: list = [match_query]

        if scope:
            sql += " AND scope = ?"
            params.append(scope)
        if user_id is not None:
            sql += " AND user_id = ?"
            params.append(str(user_id))
        if document_id is not None:
            sql += " AND document_id = ?"
            params.append(str(document_id))

        sql += " ORDER BY rank ASC LIMIT ?"
        params.append(limit)

        try:
            with self._connection() as connection:
                rows = connection.execute(sql, params).fetchall()
        except sqlite3.OperationalError:
            return []

        return [
            Document(
                page_content=row[0],
                metadata={
                    "document_name": row[1],
                    "page": row[2],
                    "article": row[3],
                    "scope": row[4],
                    "user_id": row[5],
                    "document_id": row[6],
                    "lexical_score": row[7],
                },
            )
            for row in rows
        ]

    def delete_document(self, document_id) -> int:
        """Elimina todos los fragmentos de un documento privado."""
        if not self.enabled:
            return 0

        with self._connection() as connection:
            cursor = connection.execute(
                "DELETE FROM chunks WHERE document_id = ?",
                (str(document_id),),
            )
            return cursor.rowcount

    def count(self, scope: str | None = None) -> int:
        if not self.enabled:
            return 0

        sql = "SELECT COUNT(*) FROM chunks"
        params: list = []
        if scope:
            sql += " WHERE scope = ?"
            params.append(scope)

        with self._connection() as connection:
            return int(connection.execute(sql, params).fetchone()[0])

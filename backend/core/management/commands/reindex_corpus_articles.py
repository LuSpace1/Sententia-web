"""Reindexa el corpus en una colección Chroma con chunks por artículo."""

from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from langchain_chroma import Chroma
from langchain_community.document_loaders import PyPDFLoader, TextLoader

from core.lexical_index import LexicalIndex
from core.rag_logic import (
    _CHROMA_DIR,
    _DATA_DIR,
    _SUPPORTED_EXTENSIONS,
    LegalRAG,
    ModelDependencyError,
)


class Command(BaseCommand):
    help = (
        "Construye una colección Chroma nueva con chunks que comienzan en cada "
        "artículo. Permite evaluar una recuperación densa más precisa sin "
        "tocar la colección actual."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--collection",
            default="langchain_articles",
            help="Nombre de la colección destino (por defecto: langchain_articles).",
        )
        parser.add_argument(
            "--data-dir",
            default=str(_DATA_DIR),
            help="Carpeta con los PDFs/TXT/MD del corpus.",
        )
        parser.add_argument(
            "--batch-size",
            type=int,
            default=500,
            help="Documentos por lote de embedding (por defecto: 500).",
        )
        parser.add_argument(
            "--limit",
            type=int,
            default=0,
            help="Limita la cantidad de chunks para una prueba rápida.",
        )
        parser.add_argument(
            "--force",
            action="store_true",
            help="Reemplaza la colección destino si ya tiene documentos.",
        )

    def handle(self, *args, **options):
        data_dir = Path(options["data_dir"])
        if not data_dir.exists():
            raise CommandError(f"No existe la carpeta {data_dir}")

        files = sorted(
            path
            for path in data_dir.iterdir()
            if path.is_file() and path.suffix.lower() in _SUPPORTED_EXTENSIONS
        )
        if not files:
            raise CommandError(f"No hay documentos compatibles en {data_dir}")

        rag = LegalRAG()
        try:
            rag._require_model(
                rag._embed_model_name,
                "generar los embeddings de la colección por artículo",
            )
        except ModelDependencyError as exc:
            raise CommandError(str(exc)) from exc

        pages = []
        for file_path in files:
            suffix = file_path.suffix.lower()
            if suffix == ".pdf":
                loader = PyPDFLoader(str(file_path))
            else:
                loader = TextLoader(str(file_path), encoding="utf-8")
            pages.extend(loader.load())

        chunks = []
        for page in pages:
            raw_name = (page.metadata or {}).get("source") or "Documento"
            document_name = Path(str(raw_name)).name
            chunks.extend(
                LexicalIndex._article_documents(page, document_name)
            )

        if options["limit"]:
            chunks = chunks[: options["limit"]]
        if not chunks:
            raise CommandError("No se pudieron extraer fragmentos de los documentos.")

        target = options["collection"]
        existing = Chroma(
            collection_name=target,
            persist_directory=_CHROMA_DIR,
            embedding_function=rag.embeddings,
        )
        existing_count = existing._collection.count()
        if existing_count and not options["force"]:
            raise CommandError(
                f'La colección "{target}" ya tiene {existing_count} documentos. '
                "Usa --force para reconstruirla."
            )
        if existing_count:
            existing.delete_collection()

        store = Chroma(
            collection_name=target,
            persist_directory=_CHROMA_DIR,
            embedding_function=rag.embeddings,
        )

        batch_size = max(1, options["batch_size"])
        for offset in range(0, len(chunks), batch_size):
            batch = chunks[offset:offset + batch_size]
            store.add_documents(batch)
            self.stdout.write(
                f"  {min(offset + batch_size, len(chunks))}/{len(chunks)} fragmentos"
            )

        total = store._collection.count()
        self.stdout.write(self.style.SUCCESS(
            f'Colección "{target}" reconstruida con {total} fragmentos.'
        ))
        self.stdout.write(
            f"Para usarla, define RAG_CORPUS_COLLECTION={target} y reinicia el backend."
        )

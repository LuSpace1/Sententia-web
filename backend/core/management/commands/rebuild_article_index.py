"""Reconstruye el índice léxico de artículos usado por el RAG."""

from pathlib import Path

from django.core.management.base import BaseCommand

from core.lexical_index import LexicalIndex
from core.rag_logic import _DATA_DIR, _LEXICAL_DB_PATH, _SUPPORTED_EXTENSIONS


class Command(BaseCommand):
    help = (
        "Reconstruye el índice FTS5 de artículos desde los PDFs del corpus. "
        "Evita el costo de indexación en la primera consulta."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--data-dir",
            default=str(_DATA_DIR),
            help="Carpeta con los documentos del corpus (por defecto: data/).",
        )
        parser.add_argument(
            "--db",
            default=str(_LEXICAL_DB_PATH),
            help="Ruta del índice SQLite FTS5 (por defecto: data/lexical.db).",
        )

    def handle(self, *args, **options):
        data_dir = Path(options["data_dir"])
        if not data_dir.exists():
            self.stderr.write(f"No existe la carpeta {data_dir}")
            return

        files = sorted(
            path
            for path in data_dir.iterdir()
            if path.is_file() and path.suffix.lower() in _SUPPORTED_EXTENSIONS
        )
        if not files:
            self.stderr.write(
                f"No hay documentos compatibles en {data_dir} "
                f"({', '.join(_SUPPORTED_EXTENSIONS)})."
            )
            return

        index = LexicalIndex(options["db"])
        if not index.enabled:
            self.stderr.write(
                "SQLite FTS5 no está disponible en este Python. "
                "El sistema seguirá usando solo la búsqueda densa."
            )
            return

        total = index.build_from_files(files, scope="corpus")
        self.stdout.write(
            self.style.SUCCESS(
                f"Índice reconstruido: {total} fragmentos de {len(files)} documentos."
            )
        )

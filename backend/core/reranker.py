"""Reranker local multilingüe basado en ONNX.

La recuperación densa prioriza similitud semántica global y puede dejar arriba
fragmentos genéricos o páginas de índice. Este cross-encoder evalúa cada par
(consulta, fragmento) y reordena los candidatos antes de construir el contexto.

Usa el modelo Apache 2.0 mMARCO MiniLMv2 multilingüe (~225 MB) con
``onnxruntime`` y ``tokenizers``; no requiere torch ni GPU.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

_MODEL_REPO = "cross-encoder/mmarco-mMiniLMv2-L12-H384-v1"
_MODEL_FILE = "onnx/model_O4.onnx"
_TOKENIZER_FILE = "tokenizer.json"


class OnnxReranker:
    """Carga perezosa del cross-encoder; si falla, el RAG sigue funcionando."""

    def __init__(
        self,
        model_dir: str | Path,
        enabled: bool = True,
        max_length: int = 512,
    ):
        self.model_dir = Path(model_dir)
        self.max_length = max_length
        self.enabled = bool(enabled)
        self._loaded = False
        self._session = None
        self._tokenizer = None
        self._input_names: set[str] = set()

    def _ensure_files(self) -> None:
        model_path = self.model_dir / _MODEL_FILE
        tokenizer_path = self.model_dir / _TOKENIZER_FILE
        if model_path.exists() and tokenizer_path.exists():
            return

        from huggingface_hub import hf_hub_download

        self.model_dir.mkdir(parents=True, exist_ok=True)
        for filename in (_MODEL_FILE, _TOKENIZER_FILE, "config.json"):
            hf_hub_download(
                repo_id=_MODEL_REPO,
                filename=filename,
                local_dir=str(self.model_dir),
            )

    def _load(self) -> None:
        if self._loaded:
            return
        self._loaded = True

        if not self.enabled:
            return

        try:
            self._ensure_files()
            self._session = ort.InferenceSession(
                str(self.model_dir / _MODEL_FILE),
                providers=["CPUExecutionProvider"],
            )
            self._tokenizer = Tokenizer.from_file(
                str(self.model_dir / _TOKENIZER_FILE)
            )
            self._tokenizer.enable_truncation(max_length=self.max_length)
            pad_id = self._tokenizer.token_to_id("[PAD]")
            pad_token = "[PAD]"
            if pad_id is None:
                pad_id = self._tokenizer.token_to_id("<pad>")
                pad_token = "<pad>"
            self._tokenizer.enable_padding(
                pad_id=1 if pad_id is None else pad_id,
                pad_token=pad_token,
            )
            self._input_names = {
                item.name for item in self._session.get_inputs()
            }
        except Exception:
            # Sin modelo, sin red o sin onnxruntime: se mantiene el orden denso.
            self.enabled = False
            self._session = None
            self._tokenizer = None

    def score(self, query: str, texts: list[str]) -> list[float]:
        """Devuelve un score de relevancia por cada texto."""
        self._load()
        if not self.enabled or not texts or self._session is None:
            return []

        try:
            encodings = self._tokenizer.encode_batch([
                (query, text or "") for text in texts
            ])
            input_ids = np.array(
                [encoding.ids for encoding in encodings],
                dtype=np.int64,
            )
            attention_mask = np.array(
                [encoding.attention_mask for encoding in encodings],
                dtype=np.int64,
            )
            feeds = {
                "input_ids": input_ids,
                "attention_mask": attention_mask,
            }
            if "token_type_ids" in self._input_names:
                feeds["token_type_ids"] = np.zeros_like(input_ids)

            logits = self._session.run(None, feeds)[0].reshape(-1)
            return (1.0 / (1.0 + np.exp(-logits))).tolist()
        except Exception:
            return []

    def rerank(self, query: str, documents, top_k: int = 6):
        """Reordena documentos por relevancia y conserva ``top_k``."""
        self._load()
        if not self.enabled or not documents:
            return documents

        scores = self.score(
            query,
            [document.page_content or "" for document in documents],
        )
        if len(scores) != len(documents):
            return documents

        ranked = sorted(
            zip(documents, scores),
            key=lambda item: item[1],
            reverse=True,
        )

        results = []
        for document, score in ranked[:max(1, top_k)]:
            document.metadata = {
                **(document.metadata or {}),
                "rerank_score": float(score),
            }
            results.append(document)
        return results

import json
import os
import urllib.request
from pathlib import Path

from django.contrib.auth import authenticate
from django.contrib.auth.hashers import make_password
from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.core.files.storage import FileSystemStorage
from django.http import StreamingHttpResponse
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.authtoken.models import Token
from rest_framework.response import Response
from rest_framework.views import APIView

from langchain_core.messages import AIMessage, HumanMessage

from .models import (
    Conversation,
    CorpusDocument,
    DocumentDraft,
    DocumentReview,
    Message as ChatMessage,
    MessageFeedback,
    UserDocument,
    UserPreference,
)
from .rag_logic import LegalRAG, ModelDependencyError
from .serializers import (
    ConversationSerializer,
    CorpusDocumentSerializer,
    DocumentDraftSerializer,
    DocumentReviewSerializer,
    MessageFeedbackSerializer,
    UserDocumentSerializer,
    UserPreferenceSerializer,
    UserSerializer,
)

# Instancia compartida del sistema RAG (se inicializa una sola vez)
_rag_system = LegalRAG()

_DATA_DIR = Path(__file__).resolve().parent.parent.parent / "data"
_SUPPORTED_EXTENSIONS = (".pdf", ".txt", ".md")
_MAX_PRIVATE_DOCUMENT_SIZE = 20 * 1024 * 1024  # 20 MB

_CORPUS_TITLE_OVERRIDES = {
    "Constitucion_Chile.pdf": "Constitución de Chile",
    "Codigo_Civil.pdf": "Código Civil",
    "Codigo_Organico_de_Tribunales.pdf": "Código Orgánico de Tribunales",
    "Codigo_Penal.pdf": "Código Penal",
    "Codigo_Procesal_Penal.pdf": "Código Procesal Penal",
    "Codigo_Sanitario.pdf": "Código Sanitario",
    "Codigo_Tributario.pdf": "Código Tributario",
    "Codigo_de_Comercio.pdf": "Código de Comercio",
    "Codigo_de_Mineria.pdf": "Código de Minería",
    "Codigo_de_Procedimiento_Civil.pdf": "Código de Procedimiento Civil",
    "Codigo_del_Trabajo.pdf": "Código del Trabajo",
}


def _corpus_metadata() -> dict:
    """Mapa nombre de archivo → metadatos de vigencia para enriquecer las fuentes."""
    return {
        document.filename: document.source_metadata()
        for document in CorpusDocument.objects.filter(is_present=True)
    }


def _sync_corpus_documents() -> list[CorpusDocument]:
    """Sincroniza los archivos presentes en data/ con sus metadatos formales."""
    if not _DATA_DIR.exists():
        return list(CorpusDocument.objects.all())

    present_files = [
        path
        for path in _DATA_DIR.iterdir()
        if path.is_file() and path.suffix.lower() in _SUPPORTED_EXTENSIONS
    ]
    present_names = {path.name for path in present_files}

    for path in present_files:
        title = _CORPUS_TITLE_OVERRIDES.get(
            path.name,
            path.stem.replace("_", " ").strip() or path.name,
        )
        document, created = CorpusDocument.objects.get_or_create(
            filename=path.name,
            defaults={"title": title[:255], "is_present": True},
        )
        updates = []
        if not created and not document.is_present:
            document.is_present = True
            updates.append("is_present")
        if not created and path.name in _CORPUS_TITLE_OVERRIDES and document.title != title:
            document.title = title
            updates.append("title")
        if updates:
            document.save(update_fields=[*updates, "updated_at"])

    for document in CorpusDocument.objects.exclude(filename__in=present_names):
        if document.is_present:
            document.is_present = False
            document.save(update_fields=["is_present", "updated_at"])

    return list(CorpusDocument.objects.all())


def _conversation_title(question: str, guided: bool) -> str:
    """Genera un título breve; en consultas guiadas usa el área, no el prompt completo."""
    if guided:
        for line in question.splitlines():
            if line.lower().startswith("área del derecho:"):
                area = line.split(":", 1)[1].strip()
                if area:
                    return f"Consulta guiada · {area}"[:200]
        return "Consulta guiada"
    return question[:80]


def _conversation_sources(conversation: Conversation) -> list[dict]:
    """Fuentes únicas citadas en una conversación, conservando el orden de aparición."""
    sources = []
    seen = set()
    for message in conversation.messages.all():
        for source in message.sources or []:
            key = (
                source.get("document"),
                source.get("page"),
                (source.get("excerpt") or "")[:120],
            )
            if key in seen:
                continue
            seen.add(key)
            sources.append(source)
    return sources


class HealthView(APIView):
    """Endpoint para verificar el estado del backend y de Ollama."""

    permission_classes = [permissions.AllowAny]

    def get(self, request):
        ollama_online = _rag_system._is_ollama_running()
        return Response({
            "status": "ok" if ollama_online else "degraded",
            "ollama": ollama_online,
        })


class RegisterView(APIView):
    """Endpoint para crear una cuenta de usuario y obtener su token."""

    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = UserSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        user = serializer.save()
        token, _ = Token.objects.get_or_create(user=user)
        return Response(
            {
                "token": token.key,
                "username": user.username,
                "is_staff": user.is_staff,
                "message": "Usuario registrado con éxito",
            },
            status=status.HTTP_201_CREATED,
        )


class LoginView(APIView):
    """Endpoint para autenticar a un usuario y devolver su token."""

    permission_classes = [permissions.AllowAny]

    def post(self, request):
        username = request.data.get("username")
        password = request.data.get("password")
        user = authenticate(username=username, password=password)

        if not user:
            return Response(
                {"error": "Credenciales inválidas"},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        token, _ = Token.objects.get_or_create(user=user)
        return Response({
            "token": token.key,
            "username": user.username,
            "is_staff": user.is_staff,
        })


class DemoLoginView(APIView):
    """Endpoint para entrar al modo demo sin depender de un token fijo en el frontend."""

    permission_classes = [permissions.AllowAny]

    def post(self, request):
        user, _ = User.objects.get_or_create(
            username="demo",
            defaults={"email": "", "is_active": True},
        )

        if not user.password or user.password == "!":
            user.password = make_password(None)
            user.save(update_fields=["password"])

        token, _ = Token.objects.get_or_create(user=user)
        return Response(
            {
                "token": token.key,
                "username": user.username,
                "is_staff": user.is_staff,
                "isDemo": True,
            }
        )


class ConversationListView(APIView):
    """Lista y crea conversaciones del usuario autenticado."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        conversations = (
            Conversation.objects
            .filter(user=request.user)
            .prefetch_related("messages__feedbacks")
        )
        return Response(
            ConversationSerializer(
                conversations,
                many=True,
                context={"request": request},
            ).data
        )

    def post(self, request):
        title = (request.data.get("title") or "Nueva consulta legal").strip()[:200]
        conversation = Conversation.objects.create(
            user=request.user,
            title=title or "Nueva consulta legal",
        )
        return Response(
            ConversationSerializer(
                conversation,
                context={"request": request},
            ).data,
            status=status.HTTP_201_CREATED,
        )


class ConversationDetailView(APIView):
    """Consulta, actualiza o elimina una conversación propia."""

    permission_classes = [permissions.IsAuthenticated]

    @staticmethod
    def _get_conversation(request, conversation_id):
        try:
            return (
                Conversation.objects
                .prefetch_related("messages__feedbacks")
                .get(pk=conversation_id, user=request.user)
            )
        except (Conversation.DoesNotExist, ValidationError, ValueError):
            return None

    def get(self, request, conversation_id):
        conversation = self._get_conversation(request, conversation_id)
        if not conversation:
            return Response(
                {"error": "Conversación no encontrada"},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(
            ConversationSerializer(
                conversation,
                context={"request": request},
            ).data
        )

    def patch(self, request, conversation_id):
        conversation = self._get_conversation(request, conversation_id)
        if not conversation:
            return Response(
                {"error": "Conversación no encontrada"},
                status=status.HTTP_404_NOT_FOUND,
            )

        data = request.data
        if "title" in data:
            title = (data.get("title") or "").strip()[:200]
            if title:
                conversation.title = title
        if "is_pinned" in data or "isPinned" in data:
            conversation.is_pinned = bool(data.get("is_pinned", data.get("isPinned")))
        if "is_hidden" in data or "isHidden" in data:
            conversation.is_hidden = bool(data.get("is_hidden", data.get("isHidden")))

        conversation.save()
        return Response(
            ConversationSerializer(
                conversation,
                context={"request": request},
            ).data
        )

    def delete(self, request, conversation_id):
        conversation = self._get_conversation(request, conversation_id)
        if not conversation:
            return Response(
                {"error": "Conversación no encontrada"},
                status=status.HTTP_404_NOT_FOUND,
            )
        conversation.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ChatView(APIView):
    """Endpoint para realizar consultas al sistema RAG legal y persistirlas."""

    permission_classes = [permissions.IsAuthenticated]

    @staticmethod
    def _history_from_conversation(conversation) -> list:
        messages = list(conversation.messages.order_by("created_at"))
        history = []
        for message in messages[-8:]:
            if message.role == ChatMessage.Role.USER:
                history.append(HumanMessage(content=message.content))
            elif message.role == ChatMessage.Role.ASSISTANT:
                history.append(AIMessage(content=message.content))
        return history

    @staticmethod
    def _cleanup_failed_turn(conversation, user_message, created_conversation: bool):
        """Evita dejar conversaciones huérfanas cuando falla una consulta."""
        try:
            user_message.delete()
            if created_conversation and not conversation.messages.exists():
                conversation.delete()
        except Exception:
            pass

    def _stream_response(
        self,
        *,
        question,
        chat_history,
        conversation,
        user_message,
        created_conversation,
        private_collection,
        guided,
        preferences,
    ):
        """Devuelve NDJSON con tokens y un evento final persistido."""

        def event_stream():
            answer_parts = []
            try:
                for event in _rag_system.stream_query_with_sources(
                    question,
                    chat_history=chat_history,
                    private_collection=private_collection,
                    study_mode=preferences.student_mode,
                    guided=guided,
                    corpus_metadata=_corpus_metadata(),
                ):
                    event_type = event.get("type")
                    if event_type == "token":
                        answer_parts.append(event.get("content", ""))
                        yield json.dumps(
                            {"type": "token", "content": event.get("content", "")},
                            ensure_ascii=False,
                        ) + "\n"
                        continue

                    if event_type == "done":
                        assistant_message = ChatMessage.objects.create(
                            conversation=conversation,
                            role=ChatMessage.Role.ASSISTANT,
                            content=event["answer"],
                            sources=event.get("sources", []),
                            next_steps=event.get("next_steps", []),
                            metadata={
                                "guided": guided,
                                "study_mode": preferences.student_mode,
                            },
                        )
                        conversation.save()
                        yield json.dumps({
                            "type": "done",
                            "answer": assistant_message.content,
                            "sources": assistant_message.sources,
                            "next_steps": assistant_message.next_steps,
                            "conversation_id": str(conversation.id),
                            "message_id": str(assistant_message.id),
                            "title": conversation.title,
                            "guided": guided,
                            "study_mode": preferences.student_mode,
                            "citation_report": event.get("citation_report"),
                        }, ensure_ascii=False) + "\n"
                        return

                # Si el generador termina sin un evento done, se trata como error.
                raise RuntimeError("El stream terminó sin un evento done")
            except Exception as exc:
                partial = "".join(answer_parts).strip()
                if partial:
                    assistant_message = ChatMessage.objects.create(
                        conversation=conversation,
                        role=ChatMessage.Role.ASSISTANT,
                        content=(
                            partial
                            + "\n\n> ⚠️ La respuesta se interrumpió antes de finalizar. "
                            "Intenta nuevamente."
                        ),
                        sources=[],
                        next_steps=[],
                        metadata={
                            "guided": guided,
                            "study_mode": preferences.student_mode,
                        },
                    )
                    conversation.save()
                    yield json.dumps({
                        "type": "error",
                        "error": str(exc),
                        "partial": True,
                        "conversation_id": str(conversation.id),
                        "message_id": str(assistant_message.id),
                    }, ensure_ascii=False) + "\n"
                else:
                    self._cleanup_failed_turn(
                        conversation,
                        user_message,
                        created_conversation,
                    )
                    yield json.dumps(
                        {"type": "error", "error": str(exc)},
                        ensure_ascii=False,
                    ) + "\n"

        response = StreamingHttpResponse(
            event_stream(),
            content_type="application/x-ndjson",
        )
        response["Cache-Control"] = "no-cache"
        response["X-Accel-Buffering"] = "no"
        return response

    def post(self, request):
        question = (request.data.get("question") or "").strip()
        if not question:
            return Response(
                {"error": "La pregunta es obligatoria"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        guided = bool(request.data.get("guided"))
        preferences, _ = UserPreference.objects.get_or_create(user=request.user)

        conversation = None
        conversation_id = request.data.get("conversation_id")
        if conversation_id:
            try:
                conversation = Conversation.objects.get(
                    pk=conversation_id,
                    user=request.user,
                )
            except (Conversation.DoesNotExist, ValidationError, ValueError):
                return Response(
                    {"error": "Conversación no encontrada"},
                    status=status.HTTP_404_NOT_FOUND,
                )

        created_conversation = conversation is None
        is_first_message = created_conversation or not conversation.messages.exists()

        if created_conversation:
            conversation = Conversation.objects.create(
                user=request.user,
                title=_conversation_title(question, guided),
            )

        # El historial se toma de la base cuando la conversación ya existe.
        if not created_conversation:
            chat_history = self._history_from_conversation(conversation)
        else:
            chat_history = []
            for message in request.data.get("chat_history", []):
                if message.get("role") == "user":
                    chat_history.append(HumanMessage(content=message.get("content", "")))
                elif message.get("role") == "assistant":
                    chat_history.append(AIMessage(content=message.get("content", "")))

        user_message = ChatMessage.objects.create(
            conversation=conversation,
            role=ChatMessage.Role.USER,
            content=question,
            metadata={"guided": True} if guided else {},
        )

        if is_first_message:
            conversation.title = _conversation_title(question, guided)
            conversation.save()

        # Verificar que Ollama está corriendo antes de cualquier otra operación
        if not _rag_system._is_ollama_running():
            self._cleanup_failed_turn(conversation, user_message, created_conversation)
            return Response(
                {
                    "error": "El servidor de Ollama no responde. Asegúrate de que Ollama esté abierto y corriendo en tu equipo.",
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        # Detectar TODOS los modelos faltantes de una sola vez
        missing = _rag_system.get_missing_models()
        if missing:
            self._cleanup_failed_turn(conversation, user_message, created_conversation)
            if len(missing) == 1:
                m = missing[0]
                return Response(
                    {
                        "error": f'Falta el modelo de Ollama "{m["model"]}"',
                        "code": "ollama_model_missing",
                        "model": m["model"],
                        "purpose": m["purpose"],
                        "message": (
                            f'Falta el modelo "{m["model"]}" en Ollama. '
                            f'Se usa para {m["purpose"]}. '
                            "Si aceptas descargarlo, el sistema podrá funcionar correctamente."
                        ),
                    },
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                )
            return Response(
                {
                    "error": f'Faltan {len(missing)} modelos en Ollama',
                    "code": "ollama_models_missing",
                    "models": missing,
                    "message": (
                        f'Faltan {len(missing)} modelos requeridos: '
                        f'{", ".join(m["model"] for m in missing)}. '
                        "Descárgalos para que el sistema pueda funcionar correctamente."
                    ),
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        private_collection = None
        if UserDocument.objects.filter(
            user=request.user,
            status=UserDocument.Status.READY,
        ).exists():
            private_collection = _rag_system.private_collection_name(request.user.id)

        if request.data.get("stream"):
            return self._stream_response(
                question=question,
                chat_history=chat_history,
                conversation=conversation,
                user_message=user_message,
                created_conversation=created_conversation,
                private_collection=private_collection,
                guided=guided,
                preferences=preferences,
            )

        try:
            result = _rag_system.query_with_sources(
                question,
                chat_history=chat_history,
                private_collection=private_collection,
                study_mode=preferences.student_mode,
                guided=guided,
                corpus_metadata=_corpus_metadata(),
            )
        except ModelDependencyError as exc:
            self._cleanup_failed_turn(conversation, user_message, created_conversation)
            return Response(
                {
                    "error": str(exc),
                    "code": "ollama_model_missing",
                    "model": exc.model_name,
                    "purpose": exc.purpose,
                    "message": (
                        f'Falta el modelo "{exc.model_name}" en Ollama. '
                        f'Se usa para {exc.purpose}. '
                        "Si aceptas descargarlo, el sistema podrá indexar el corpus local y responder con contexto legal."
                    ),
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except Exception as exc:
            self._cleanup_failed_turn(conversation, user_message, created_conversation)
            return Response(
                {"error": str(exc)},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        assistant_message = ChatMessage.objects.create(
            conversation=conversation,
            role=ChatMessage.Role.ASSISTANT,
            content=result["answer"],
            sources=result.get("sources", []),
            next_steps=result.get("next_steps", []),
            metadata={"guided": guided, "study_mode": preferences.student_mode},
        )
        conversation.save()

        return Response({
            "answer": assistant_message.content,
            "sources": assistant_message.sources,
            "next_steps": assistant_message.next_steps,
            "conversation_id": str(conversation.id),
            "message_id": str(assistant_message.id),
            "title": conversation.title,
            "guided": guided,
            "study_mode": preferences.student_mode,
            "citation_report": result.get("citation_report"),
        })


class PreferencesView(APIView):
    """Consulta y actualiza las preferencias del usuario autenticado."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        preferences, _ = UserPreference.objects.get_or_create(user=request.user)
        return Response(UserPreferenceSerializer(preferences).data)

    def patch(self, request):
        preferences, _ = UserPreference.objects.get_or_create(user=request.user)
        if "student_mode" in request.data or "studentMode" in request.data:
            preferences.student_mode = bool(
                request.data.get("student_mode", request.data.get("studentMode"))
            )
            preferences.save(update_fields=["student_mode", "updated_at"])
        return Response(UserPreferenceSerializer(preferences).data)


class CorpusListView(APIView):
    """Lista el corpus compartido y sus metadatos de vigencia."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        documents = _sync_corpus_documents()
        return Response({
            "documents": CorpusDocumentSerializer(documents, many=True).data,
            "canEdit": request.user.is_staff,
        })


class CorpusDetailView(APIView):
    """Permite al equipo administrador registrar la vigencia de un documento."""

    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, document_id):
        if not request.user.is_staff:
            return Response(
                {"error": "Solo el equipo administrador puede editar la vigencia del corpus."},
                status=status.HTTP_403_FORBIDDEN,
            )

        try:
            document = CorpusDocument.objects.get(pk=document_id)
        except (CorpusDocument.DoesNotExist, ValidationError, ValueError):
            return Response(
                {"error": "Documento no encontrado"},
                status=status.HTTP_404_NOT_FOUND,
            )

        serializer = CorpusDocumentSerializer(
            document,
            data=request.data,
            partial=True,
        )
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        serializer.save()
        return Response(serializer.data)


class ConversationSummaryView(APIView):
    """Genera un resumen exportable de la conversación para asesoría profesional."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, conversation_id):
        try:
            conversation = (
                Conversation.objects
                .prefetch_related("messages")
                .get(pk=conversation_id, user=request.user)
            )
        except (Conversation.DoesNotExist, ValidationError, ValueError):
            return Response(
                {"error": "Conversación no encontrada"},
                status=status.HTTP_404_NOT_FOUND,
            )

        messages = list(conversation.messages.order_by("created_at"))
        if not messages:
            return Response(
                {"error": "La conversación todavía no tiene mensajes."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        payload = [
            {"role": message.role, "content": message.content}
            for message in messages
        ]
        sources = _conversation_sources(conversation)
        result = _rag_system.summarize_conversation(
            payload,
            sources,
            title=conversation.title,
        )

        return Response({
            "markdown": result["markdown"],
            "usedLlm": result.get("used_llm", False),
            "title": conversation.title,
            "generatedAt": timezone.now().isoformat(),
        })


class ConversationDraftListView(APIView):
    """Lista y genera borradores legales a partir de una conversación."""

    permission_classes = [permissions.IsAuthenticated]

    @staticmethod
    def _get_conversation(request, conversation_id):
        try:
            return (
                Conversation.objects
                .prefetch_related("messages")
                .get(pk=conversation_id, user=request.user)
            )
        except (Conversation.DoesNotExist, ValidationError, ValueError):
            return None

    def get(self, request, conversation_id):
        conversation = self._get_conversation(request, conversation_id)
        if not conversation:
            return Response(
                {"error": "Conversación no encontrada"},
                status=status.HTTP_404_NOT_FOUND,
            )
        drafts = DocumentDraft.objects.filter(
            conversation=conversation,
            user=request.user,
        )
        return Response(DocumentDraftSerializer(drafts, many=True).data)

    def post(self, request, conversation_id):
        conversation = self._get_conversation(request, conversation_id)
        if not conversation:
            return Response(
                {"error": "Conversación no encontrada"},
                status=status.HTTP_404_NOT_FOUND,
            )

        document_type = (request.data.get("document_type") or "").strip()
        if document_type not in DocumentDraft.Type.values:
            return Response(
                {"error": "Tipo de documento no válido."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        instructions = (request.data.get("instructions") or "").strip()[:2000]
        messages = list(conversation.messages.order_by("created_at"))
        if not messages:
            return Response(
                {"error": "La conversación todavía no tiene mensajes."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        payload = [
            {"role": message.role, "content": message.content}
            for message in messages
        ]
        sources = _conversation_sources(conversation)
        result = _rag_system.generate_draft(
            document_type,
            instructions,
            payload,
            sources,
            title=conversation.title,
        )

        draft = DocumentDraft.objects.create(
            user=request.user,
            conversation=conversation,
            document_type=document_type,
            title=(
                f"{draft_label(document_type)} · {conversation.title}"
            )[:200],
            content=result["markdown"],
            instructions=instructions,
        )
        return Response(
            {
                **DocumentDraftSerializer(draft).data,
                "usedLlm": result.get("used_llm", False),
            },
            status=status.HTTP_201_CREATED,
        )


class DocumentDraftDetailView(APIView):
    """Elimina un borrador propio."""

    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, draft_id):
        try:
            draft = DocumentDraft.objects.get(pk=draft_id, user=request.user)
        except (DocumentDraft.DoesNotExist, ValidationError, ValueError):
            return Response(
                {"error": "Borrador no encontrado"},
                status=status.HTTP_404_NOT_FOUND,
            )
        draft.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MessageFeedbackView(APIView):
    """Registra o elimina la valoración de una respuesta propia."""

    permission_classes = [permissions.IsAuthenticated]

    @staticmethod
    def _get_message(request, message_id):
        try:
            return ChatMessage.objects.select_related("conversation").get(
                pk=message_id,
                conversation__user=request.user,
                role=ChatMessage.Role.ASSISTANT,
            )
        except (ChatMessage.DoesNotExist, ValidationError, ValueError):
            return None

    def post(self, request, message_id):
        message = self._get_message(request, message_id)
        if not message:
            return Response(
                {"error": "Mensaje no encontrado"},
                status=status.HTTP_404_NOT_FOUND,
            )

        rating = (request.data.get("rating") or "").strip()
        if rating not in MessageFeedback.Rating.values:
            return Response(
                {"error": "Valoración no válida."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        reason = (request.data.get("reason") or "").strip()
        if reason and reason not in MessageFeedback.Reason.values:
            return Response(
                {"error": "Motivo no válido."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        source_id = (request.data.get("source_id") or request.data.get("sourceId") or "").strip()
        if source_id:
            valid_ids = {source.get("id") for source in message.sources or []}
            if source_id not in valid_ids:
                return Response(
                    {"error": "La fuente indicada no pertenece a esta respuesta."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if rating == MessageFeedback.Rating.HELPFUL:
            reason = ""
            source_id = ""

        feedback, _ = MessageFeedback.objects.update_or_create(
            message=message,
            user=request.user,
            defaults={
                "rating": rating,
                "reason": reason,
                "source_id": source_id,
                "comment": (request.data.get("comment") or "").strip()[:1000],
            },
        )
        return Response(MessageFeedbackSerializer(feedback).data)

    def delete(self, request, message_id):
        message = self._get_message(request, message_id)
        if not message:
            return Response(
                {"error": "Mensaje no encontrado"},
                status=status.HTTP_404_NOT_FOUND,
            )
        MessageFeedback.objects.filter(message=message, user=request.user).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


def draft_label(document_type: str) -> str:
    """Etiqueta legible para el título de un borrador."""
    return dict(DocumentDraft.Type.choices).get(document_type, "Documento legal")


class TrainView(APIView):
    """Agrega documentos al corpus legal compartido de esta instalación."""

    permission_classes = [permissions.IsAdminUser]

    def post(self, request):
        if "file" not in request.FILES:
            return Response(
                {"error": "No se proporcionó ningún archivo"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        uploaded_file = request.FILES["file"]
        filename = uploaded_file.name

        if not filename.lower().endswith(_SUPPORTED_EXTENSIONS):
            return Response(
                {"error": "Formato no soportado. Usa .pdf, .txt o .md"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        os.makedirs(_DATA_DIR, exist_ok=True)
        fs = FileSystemStorage(location=str(_DATA_DIR))
        saved_filename = fs.save(filename, uploaded_file)
        file_path = str(_DATA_DIR / saved_filename)

        try:
            result = _rag_system.ingest_file(file_path)
            return Response({"message": result})
        except Exception as exc:
            if os.path.exists(file_path):
                os.remove(file_path)
            return Response(
                {"error": str(exc)},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )


class PrivateDocumentListView(APIView):
    """Lista y sube documentos privados del usuario autenticado."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        documents = UserDocument.objects.filter(user=request.user)
        return Response(UserDocumentSerializer(documents, many=True).data)

    def post(self, request):
        if "file" not in request.FILES:
            return Response(
                {"error": "No se proporcionó ningún archivo"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        uploaded_file = request.FILES["file"]
        filename = uploaded_file.name
        if not filename.lower().endswith(_SUPPORTED_EXTENSIONS):
            return Response(
                {"error": "Formato no soportado. Usa .pdf, .txt o .md"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if uploaded_file.size > _MAX_PRIVATE_DOCUMENT_SIZE:
            return Response(
                {"error": "El documento supera el límite de 20 MB."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        document = UserDocument.objects.create(
            user=request.user,
            original_name=filename[:255],
            size=uploaded_file.size,
            status=UserDocument.Status.PROCESSING,
        )

        target_dir = _DATA_DIR / "private" / str(request.user.id)
        os.makedirs(target_dir, exist_ok=True)
        suffix = Path(filename).suffix.lower()
        stored_name = f"{document.id}{suffix}"
        stored_path = target_dir / stored_name

        with open(stored_path, "wb") as destination:
            for chunk in uploaded_file.chunks():
                destination.write(chunk)

        document.stored_path = str(stored_path)
        document.save(update_fields=["stored_path"])

        try:
            chunk_count = _rag_system.ingest_private_file(
                str(stored_path),
                user_id=request.user.id,
                document_id=document.id,
                document_name=document.original_name,
            )
            document.chunk_count = chunk_count
            document.status = UserDocument.Status.READY
            document.error = ""
            document.save(update_fields=["chunk_count", "status", "error"])
        except Exception as exc:
            document.status = UserDocument.Status.ERROR
            document.error = str(exc)
            document.save(update_fields=["status", "error"])
            if stored_path.exists():
                stored_path.unlink()
            return Response(
                {
                    "error": f"No se pudo indexar el documento: {exc}",
                    "document": UserDocumentSerializer(document).data,
                },
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        return Response(
            UserDocumentSerializer(document).data,
            status=status.HTTP_201_CREATED,
        )


class PrivateDocumentDetailView(APIView):
    """Elimina un documento privado y todos sus fragmentos indexados."""

    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, document_id):
        try:
            document = UserDocument.objects.get(
                pk=document_id,
                user=request.user,
            )
        except (UserDocument.DoesNotExist, ValidationError, ValueError):
            return Response(
                {"error": "Documento no encontrado"},
                status=status.HTTP_404_NOT_FOUND,
            )

        try:
            _rag_system.delete_private_document(request.user.id, document.id)
        except Exception:
            # Aunque Chroma falle, el registro y el archivo deben poder eliminarse.
            pass

        stored_path = Path(document.stored_path) if document.stored_path else None
        if stored_path and stored_path.exists():
            try:
                stored_path.unlink()
            except OSError:
                pass

        document.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class PrivateDocumentReviewView(APIView):
    """Consulta y genera la revisión de un documento privado del usuario."""

    permission_classes = [permissions.IsAuthenticated]

    @staticmethod
    def _get_document(request, document_id):
        try:
            return UserDocument.objects.get(pk=document_id, user=request.user)
        except (UserDocument.DoesNotExist, ValidationError, ValueError):
            return None

    def get(self, request, document_id):
        document = self._get_document(request, document_id)
        if not document:
            return Response(
                {"error": "Documento no encontrado"},
                status=status.HTTP_404_NOT_FOUND,
            )

        review = (
            DocumentReview.objects
            .select_related("document")
            .filter(document=document, user=request.user)
            .first()
        )
        if not review:
            return Response(
                {"error": "Este documento todavía no tiene una revisión."},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(DocumentReviewSerializer(review).data)

    def post(self, request, document_id):
        document = self._get_document(request, document_id)
        if not document:
            return Response(
                {"error": "Documento no encontrado"},
                status=status.HTTP_404_NOT_FOUND,
            )

        if document.status != UserDocument.Status.READY:
            return Response(
                {"error": "El documento todavía no está listo para revisión."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        stored_path = Path(document.stored_path) if document.stored_path else None
        if not stored_path or not stored_path.exists():
            return Response(
                {"error": "No se encontró el archivo original del documento."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            result = _rag_system.review_private_document(
                str(stored_path),
                document_name=document.original_name,
                corpus_metadata=_corpus_metadata(),
            )
        except ValueError as exc:
            return Response(
                {"error": str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except Exception:
            return Response(
                {"error": "No se pudo revisar el documento. Inténtalo nuevamente."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        review = DocumentReview.objects.create(
            user=request.user,
            document=document,
            document_type=result["document_type"],
            summary=result["summary"],
            findings=result["findings"],
            next_steps=result["next_steps"],
            sources=result["sources"],
            markdown=result["markdown"],
            used_llm=result["used_llm"],
        )
        return Response(
            DocumentReviewSerializer(review).data,
            status=status.HTTP_201_CREATED,
        )


class PullModelView(APIView):
    """Descarga un modelo de Ollama solo cuando el usuario lo autoriza."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        model_name = (request.data.get("model") or "").strip()
        if not model_name:
            return Response(
                {"error": "Debes indicar el nombre del modelo"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        payload = json.dumps({"model": model_name, "stream": True}).encode("utf-8")
        req = urllib.request.Request(
            f"{_rag_system._ollama_url}/api/pull",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )

        def event_stream():
            try:
                with urllib.request.urlopen(req, timeout=600) as response:
                    for raw_line in response:
                        if not raw_line.strip():
                            continue

                        decoded_line = raw_line.decode("utf-8").strip()
                        yield decoded_line + "\n"
            except Exception as exc:
                yield json.dumps(
                    {
                        "status": "error",
                        "error": f"No se pudo descargar el modelo: {exc}",
                    }
                ) + "\n"

        return StreamingHttpResponse(
            event_stream(),
            content_type="application/x-ndjson",
        )
